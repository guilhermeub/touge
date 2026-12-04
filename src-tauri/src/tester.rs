//! Runs the repository's test command in a task's worktree, so that Touge
//! knows whether the tests pass without taking the agent's word. See ADR 0011.

use std::collections::{BTreeMap, HashMap};
use std::path::Path;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tokio::io::{AsyncBufReadExt, AsyncRead, BufReader};
use tokio::sync::oneshot;

use crate::error::Result;
use crate::problems::{self, Problem};
use crate::runner;

/// While the tests run. The end of a long output is what the user needs.
const MAX_OUTPUT: usize = 200_000;
/// What is kept of the output after the tests end.
const MAX_SAVED: usize = 20_000;

/// The last time a task's tests ran.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Test {
    pub command: String,
    pub status: Status,
    pub output: String,
    /// The snapshot of the task's files that was tested. `None` if the task had
    /// changed nothing. The result says nothing about later files.
    pub snapshot: Option<String>,
    /// Seconds since 1970.
    pub ended_at: Option<u64>,
    /// What the output says about lines of files. Only a check has them.
    #[serde(default)]
    pub problems: Vec<Problem>,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Status {
    Running,
    Passed,
    Failed,
    /// The user stopped them, so they say nothing.
    Stopped,
}

/// What the screen shows about the tests of the task it watches.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum TestUpdate {
    /// Replaces everything the screen knew. Without a test, none has run.
    State { test: Option<Test> },
    /// More output of the tests that are running.
    Output { text: String },
}

type Watcher = Box<dyn Fn(TestUpdate) + Send>;

/// The tests of each task. Clones share the same state.
#[derive(Clone, Default)]
pub struct Tester(Arc<Mutex<Inner>>);

/// The repository's check command in each task: the same as its tests, but
/// what it prints is read for problems. See ADR 0020.
#[derive(Clone)]
pub struct Checker(pub Tester);

impl Default for Checker {
    fn default() -> Self {
        let tester = Tester::default();
        tester.lock().reads_problems = true;
        Self(tester)
    }
}

#[derive(Default)]
struct Inner {
    runs: HashMap<i64, Run>,
    /// How many runs have started. Tells a run's late output from the next run's.
    started: u64,
    /// The task on screen, and where its updates go.
    watcher: Option<(i64, Watcher)>,
    /// Whether the output of a run is read for problems when it ends.
    reads_problems: bool,
}

struct Run {
    id: u64,
    test: Test,
    /// Present while the command runs: asks it to stop, and tells when it has.
    stop: Option<(oneshot::Sender<()>, oneshot::Receiver<()>)>,
}

impl Tester {
    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Sends the task's tests now and whenever they change. `saved` is the
    /// result from an earlier launch, shown if none ran in this one.
    pub fn watch(
        &self,
        task: i64,
        saved: Option<Test>,
        watcher: impl Fn(TestUpdate) + Send + 'static,
    ) {
        let mut inner = self.lock();
        if let Some(test) = saved.filter(|_| !inner.runs.contains_key(&task)) {
            let run = Run {
                id: 0,
                test,
                stop: None,
            };
            inner.runs.insert(task, run);
        }
        inner.watcher = Some((task, Box::new(watcher)));
        inner.show(task);
    }

    #[cfg(test)]
    pub fn running(&self, task: i64) -> bool {
        self.lock()
            .runs
            .get(&task)
            .is_some_and(|run| run.stop.is_some())
    }

    /// Runs `line` inside `dir`, in place of the task's tests that are running.
    /// `snapshot` is what `dir` holds. `on_end` gets the result, unless the
    /// tests are stopped.
    pub async fn start(
        &self,
        task: i64,
        line: String,
        dir: &Path,
        env: &BTreeMap<String, String>,
        snapshot: Option<String>,
        on_end: impl FnOnce(&Test) + Send + 'static,
    ) -> Result<()> {
        self.stop(task).await;
        let mut child = runner::spawn(&line, dir, env)?;
        let stdout = child.stdout.take().expect("stdout is piped");
        let stderr = child.stderr.take().expect("stderr is piped");

        let (stop, stopped) = oneshot::channel();
        let (end, ended) = oneshot::channel();
        let id = {
            let mut inner = self.lock();
            inner.started += 1;
            let test = Test {
                command: line,
                status: Status::Running,
                output: String::new(),
                snapshot,
                ended_at: None,
                problems: Vec::new(),
            };
            let run = Run {
                id: inner.started,
                test,
                stop: Some((stop, ended)),
            };
            inner.runs.insert(task, run);
            inner.show(task);
            inner.started
        };
        let readers = [self.follow(task, id, stdout), self.follow(task, id, stderr)];

        let tester = self.clone();
        let dir = dir.to_owned();
        tokio::spawn(async move {
            let status = tokio::select! {
                exit = child.wait() => match exit {
                    Ok(exit) if exit.success() => Status::Passed,
                    _ => Status::Failed,
                },
                _ = stopped => Status::Stopped,
            };
            runner::terminate(child).await;
            // The last lines can arrive after the command ends.
            for reader in readers {
                let _ = reader.await;
            }
            let problems = tester.problems(task, id, status, &dir);
            let mut inner = tester.lock();
            if let Some(run) = inner.runs.get_mut(&task).filter(|run| run.id == id) {
                run.test.status = status;
                run.test.problems = problems;
                run.test.ended_at = SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .ok()
                    .map(|d| d.as_secs());
                tail(&mut run.test.output, MAX_SAVED);
                run.stop = None;
                if status != Status::Stopped {
                    on_end(&run.test);
                }
                inner.show(task);
            }
            let _ = end.send(());
        });
        Ok(())
    }

    /// What the output of a run that ended says about lines of files. Reads it
    /// before the output is cut, and without holding up the other tasks.
    fn problems(&self, task: i64, id: u64, status: Status, dir: &Path) -> Vec<Problem> {
        let output = {
            let inner = self.lock();
            let run = inner.runs.get(&task).filter(|run| run.id == id);
            match run {
                Some(run) if inner.reads_problems && status != Status::Stopped => {
                    run.test.output.clone()
                }
                _ => return Vec::new(),
            }
        };
        problems::parse(&output, dir)
    }

    /// Stops the task's tests and waits until their processes are gone.
    pub async fn stop(&self, task: i64) {
        let stop = self
            .lock()
            .runs
            .get_mut(&task)
            .and_then(|run| run.stop.take());
        if let Some((stop, ended)) = stop {
            let _ = stop.send(());
            let _ = ended.await;
        }
    }

    /// Stops the task's tests and forgets them.
    pub async fn forget(&self, task: i64) {
        self.stop(task).await;
        self.lock().runs.remove(&task);
    }

    pub async fn stop_all(&self) {
        let tasks: Vec<i64> = self.lock().runs.keys().copied().collect();
        for task in tasks {
            self.stop(task).await;
        }
    }

    /// Adds what the command prints to the output of the task's tests.
    fn follow(
        &self,
        task: i64,
        id: u64,
        stream: impl AsyncRead + Unpin + Send + 'static,
    ) -> tokio::task::JoinHandle<()> {
        let tester = self.clone();
        tokio::spawn(async move {
            let mut lines = BufReader::new(stream).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                let mut text = runner::clean(&line);
                text.push('\n');
                let mut inner = tester.lock();
                let Some(run) = inner.runs.get_mut(&task).filter(|run| run.id == id) else {
                    return;
                };
                run.test.output.push_str(&text);
                if run.test.output.len() > MAX_OUTPUT {
                    tail(&mut run.test.output, MAX_OUTPUT / 2);
                    inner.show(task);
                } else {
                    inner.send(task, TestUpdate::Output { text });
                }
            }
        })
    }
}

impl Inner {
    fn show(&self, task: i64) {
        let test = self.runs.get(&task).map(|run| run.test.clone());
        self.send(task, TestUpdate::State { test });
    }

    fn send(&self, task: i64, update: TestUpdate) {
        if let Some((_, watcher)) = self
            .watcher
            .as_ref()
            .filter(|(watched, _)| *watched == task)
        {
            watcher(update);
        }
    }
}

/// Keeps the last `max` bytes of `text`.
fn tail(text: &mut String, max: usize) {
    if text.len() > max {
        let mut cut = text.len() - max;
        while !text.is_char_boundary(cut) {
            cut += 1;
        }
        text.drain(..cut);
    }
}

#[cfg(test)]
mod tests {
    use std::sync::mpsc::{Receiver, channel};
    use std::time::Duration;

    use super::*;
    use crate::program::line;

    async fn run(tester: &Tester, task: i64, line: &str, dir: &Path) -> Receiver<Test> {
        let (tx, rx) = channel();
        let snapshot = Some("abc".to_owned());
        let on_end = move |test: &Test| drop(tx.send(test.clone()));
        tester
            .start(task, line.into(), dir, &BTreeMap::new(), snapshot, on_end)
            .await
            .unwrap();
        rx
    }

    async fn wait(tester: &Tester, task: i64) {
        while tester.running(task) {
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    }

    #[tokio::test]
    async fn tells_whether_the_tests_passed_and_what_was_tested() {
        let dir = tempfile::tempdir().unwrap();
        let tester = Tester::default();
        let (tx, updates) = channel();
        tester.watch(1, None, move |update| drop(tx.send(update)));
        assert_eq!(updates.try_recv(), Ok(TestUpdate::State { test: None }));

        let passed = run(
            &tester,
            1,
            line("echo one; echo two >&2", "echo one& echo two>&2"),
            dir.path(),
        )
        .await;
        let failed = run(
            &tester,
            2,
            line("echo no; exit 1", "echo no& exit 1"),
            dir.path(),
        )
        .await;
        wait(&tester, 1).await;
        wait(&tester, 2).await;

        let test = passed.try_recv().unwrap();
        assert_eq!(
            (test.status, test.snapshot.as_deref()),
            (Status::Passed, Some("abc"))
        );
        assert!(test.output.contains("one\n") && test.output.contains("two\n"));
        assert!(test.ended_at.is_some());
        let test = failed.try_recv().unwrap();
        assert_eq!(
            (test.status, test.output.as_str()),
            (Status::Failed, "no\n")
        );

        // Only the watched task's updates arrive: running, its lines, the end.
        let updates: Vec<TestUpdate> = updates.try_iter().collect();
        assert!(
            matches!(&updates[0], TestUpdate::State { test: Some(test) } if test.status == Status::Running)
        );
        assert!(
            matches!(updates.last(), Some(TestUpdate::State { test: Some(test) }) if test.status == Status::Passed)
        );
        assert!(!updates.contains(&TestUpdate::Output {
            text: "no\n".into()
        }));
    }

    #[tokio::test]
    async fn a_stopped_run_is_not_a_result() {
        let dir = tempfile::tempdir().unwrap();
        let tester = Tester::default();
        let sleeps = line("echo up; sleep 30", "echo up& ping -n 30 127.0.0.1 >nul");
        let ended = run(&tester, 1, sleeps, dir.path()).await;
        assert!(tester.running(1));
        tester.stop(1).await;
        assert!(!tester.running(1));
        assert!(ended.try_recv().is_err());

        let saved = Test {
            command: "old".into(),
            status: Status::Passed,
            output: String::new(),
            snapshot: None,
            ended_at: Some(1),
            problems: Vec::new(),
        };
        let (tx, updates) = channel();
        // This launch's run wins over the saved result.
        tester.watch(1, Some(saved.clone()), move |update| drop(tx.send(update)));
        let Ok(TestUpdate::State { test: Some(test) }) = updates.try_recv() else {
            panic!("no state");
        };
        assert_eq!(test.status, Status::Stopped);

        tester.forget(1).await;
        let (tx, updates) = channel();
        tester.watch(1, Some(saved.clone()), move |update| drop(tx.send(update)));
        assert_eq!(
            updates.try_recv(),
            Ok(TestUpdate::State { test: Some(saved) })
        );
    }

    #[tokio::test]
    async fn a_check_reads_the_problems_in_its_output() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("a.ts"), "").unwrap();
        let line = line(
            "echo 'a.ts(2,1): error TS1: no'; exit 2",
            "echo a.ts(2,1): error TS1: no& exit 2",
        );
        let found = |test: Test| {
            let places = test.problems.iter().map(|p| (p.file.clone(), p.line));
            (test.status, places.collect::<Vec<_>>())
        };

        let checker = Checker::default();
        let ended = run(&checker.0, 1, line, dir.path()).await;
        wait(&checker.0, 1).await;
        assert_eq!(
            found(ended.try_recv().unwrap()),
            (Status::Failed, vec![("a.ts".to_owned(), 2)])
        );

        let tester = Tester::default();
        let ended = run(&tester, 1, line, dir.path()).await;
        wait(&tester, 1).await;
        assert_eq!(found(ended.try_recv().unwrap()), (Status::Failed, vec![]));
    }

    #[test]
    fn keeps_the_end_of_a_long_output() {
        let mut text = "aé".repeat(10);
        tail(&mut text, 4);
        assert_eq!(text, "aé");
    }
}
