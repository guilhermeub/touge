use std::collections::{BTreeMap, HashMap};
use std::io::{Read, Write};
use std::path::Path;
use std::sync::{Arc, Mutex, MutexGuard};

use portable_pty::{ChildKiller, CommandBuilder, MasterPty, PtySize, native_pty_system};
use serde::Serialize;

use crate::error::{Error, Result};
use crate::shell_path;

/// What a terminal tells the screen.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum TerminalEvent {
    Output {
        text: String,
    },
    /// The shell ended.
    Exited,
}

struct Terminal {
    /// Tells this terminal from an earlier one of the same task.
    id: u64,
    master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    killer: Box<dyn ChildKiller + Send + Sync>,
}

#[derive(Default)]
struct Inner {
    opened: u64,
    /// By task. A task has one terminal.
    terminals: HashMap<i64, Terminal>,
}

/// The shells that the user has open, each in the worktree of a task.
#[derive(Clone, Default)]
pub struct Terminals(Arc<Mutex<Inner>>);

impl Terminals {
    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Starts the user's shell in `dir`, in place of the task's earlier one.
    pub fn open(
        &self,
        task: i64,
        dir: &Path,
        env: &BTreeMap<String, String>,
        size: (u16, u16),
        send: impl Fn(TerminalEvent) + Send + 'static,
    ) -> Result<()> {
        // The user's shell, as a login shell.
        let mut command = CommandBuilder::new_default_prog();
        if let Some(path) = shell_path::loaded() {
            command.env("PATH", path);
        }
        self.start(task, command, dir, env, size, send)
    }

    fn start(
        &self,
        task: i64,
        mut command: CommandBuilder,
        dir: &Path,
        env: &BTreeMap<String, String>,
        size: (u16, u16),
        send: impl Fn(TerminalEvent) + Send + 'static,
    ) -> Result<()> {
        self.close(task);
        command.cwd(dir);
        command.env("TERM", "xterm-256color");
        // An app opened from the desktop has no locale, and without one shells
        // refuse the letters that are not ASCII.
        if ["LC_ALL", "LC_CTYPE", "LANG"]
            .iter()
            .all(|name| command.get_env(name).is_none())
        {
            command.env(
                "LC_CTYPE",
                if cfg!(target_os = "macos") {
                    "UTF-8"
                } else {
                    "C.UTF-8"
                },
            );
        }
        for (name, value) in env {
            command.env(name, value);
        }
        let pair = native_pty_system()
            .openpty(pty_size(size))
            .map_err(failed)?;
        let mut child = pair.slave.spawn_command(command).map_err(failed)?;
        // Otherwise reading never ends after the shell does.
        drop(pair.slave);
        let mut reader = pair.master.try_clone_reader().map_err(failed)?;
        let terminal = Terminal {
            id: 0,
            writer: pair.master.take_writer().map_err(failed)?,
            killer: child.clone_killer(),
            master: pair.master,
        };
        let id = {
            let mut inner = self.lock();
            inner.opened += 1;
            let id = inner.opened;
            inner.terminals.insert(task, Terminal { id, ..terminal });
            id
        };

        let terminals = self.clone();
        let ended = std::thread::spawn(move || {
            let _ = child.wait();
            let mut inner = terminals.lock();
            let open = inner.terminals.get(&task).is_some_and(|open| open.id == id);
            let closed = open.then(|| inner.terminals.remove(&task)).flatten();
            drop(inner);
            // Closes Touge's side of the terminal. On Windows the reading
            // below ends only after this, not when the shell does.
            drop(closed);
        });
        std::thread::spawn(move || {
            let mut buffer = [0; 8192];
            let mut pending = Vec::new();
            while let Ok(read @ 1..) = reader.read(&mut buffer) {
                pending.extend_from_slice(&buffer[..read]);
                let text = take_text(&mut pending);
                if !text.is_empty() {
                    send(TerminalEvent::Output { text });
                }
            }
            let _ = ended.join();
            send(TerminalEvent::Exited);
        });
        Ok(())
    }

    /// Sends what the user typed to the task's shell.
    pub fn write(&self, task: i64, data: &str) -> Result<()> {
        let mut inner = self.lock();
        let terminal = inner.terminals.get_mut(&task).ok_or(Error::NoTerminal)?;
        let written = terminal.writer.write_all(data.as_bytes());
        written
            .and_then(|()| terminal.writer.flush())
            .map_err(|e| Error::Terminal(e.to_string()))
    }

    pub fn resize(&self, task: i64, size: (u16, u16)) -> Result<()> {
        let inner = self.lock();
        let terminal = inner.terminals.get(&task).ok_or(Error::NoTerminal)?;
        let resized = terminal.master.resize(pty_size(size));
        resized.map_err(|e| Error::Terminal(e.to_string()))
    }

    /// Ends the task's shell, if it has one.
    pub fn close(&self, task: i64) {
        if let Some(mut terminal) = self.lock().terminals.remove(&task) {
            let _ = terminal.killer.kill();
        }
    }

    pub fn close_all(&self) {
        for (_, mut terminal) in self.lock().terminals.drain() {
            let _ = terminal.killer.kill();
        }
    }
}

fn failed(error: impl std::fmt::Display) -> Error {
    Error::Terminal(error.to_string())
}

fn pty_size((cols, rows): (u16, u16)) -> PtySize {
    PtySize {
        cols: cols.max(1),
        rows: rows.max(1),
        pixel_width: 0,
        pixel_height: 0,
    }
}

/// Takes the text out of `bytes`. Leaves a character that is cut at the end
/// there, for the bytes that come next to complete.
fn take_text(bytes: &mut Vec<u8>) -> String {
    let mut text = String::new();
    loop {
        match std::str::from_utf8(bytes) {
            Ok(valid) => {
                text.push_str(valid);
                bytes.clear();
            }
            Err(e) => {
                let (valid, rest) = bytes.split_at(e.valid_up_to());
                text.push_str(&String::from_utf8_lossy(valid));
                let Some(invalid) = e.error_len() else {
                    *bytes = rest.to_vec();
                    break;
                };
                text.push(char::REPLACEMENT_CHARACTER);
                *bytes = rest[invalid..].to_vec();
                continue;
            }
        }
        break;
    }
    text
}

#[cfg(test)]
mod tests {
    use std::sync::mpsc::{Receiver, channel};
    use std::time::Duration;

    use super::*;
    use crate::program::line;

    const WAIT: Duration = Duration::from_secs(10);

    fn sh(terminals: &Terminals, task: i64, dir: &Path) -> Receiver<TerminalEvent> {
        let (tx, rx) = channel();
        let env = BTreeMap::from([("NAME".to_owned(), "touge".to_owned())]);
        let send = move |event| drop(tx.send(event));
        let command = CommandBuilder::new(line("/bin/sh", "cmd.exe"));
        terminals
            .start(task, command, dir, &env, (80, 24), send)
            .unwrap();
        // The Windows console starts by asking where the cursor is, and shows
        // nothing until it is told. In the app, xterm answers.
        if cfg!(windows) {
            wait_for(&rx, String::new(), "\x1b[6n");
            terminals.write(task, "\x1b[1;1R").unwrap();
        }
        rx
    }

    /// Reads until the output has `text`, and returns what came after it. Fails
    /// if the shell ends first.
    fn wait_for(events: &Receiver<TerminalEvent>, seen: String, text: &str) -> String {
        let mut output = seen;
        loop {
            if let Some((_, after)) = output.split_once(text) {
                return after.to_owned();
            }
            match events.recv_timeout(WAIT) {
                Ok(TerminalEvent::Output { text }) => output.push_str(&text),
                end => panic!("{end:?} without {text:?} in {output:?}"),
            }
        }
    }

    fn wait_for_exit(events: &Receiver<TerminalEvent>) {
        while events.recv_timeout(WAIT).unwrap() != TerminalEvent::Exited {}
    }

    #[test]
    fn runs_a_shell_in_the_folder_until_it_is_closed() {
        let dir = tempfile::tempdir().unwrap();
        let terminals = Terminals::default();
        let events = sh(&terminals, 1, dir.path());

        // What is typed comes back too, so each line differs from what it prints.
        let typed = line(
            "echo $NAME-$((40 + 2)) > made\n",
            "echo %NAME%-42> made\r\n",
        );
        terminals.write(1, typed).unwrap();
        let typed = line(
            "printf 'did%s\\n' -é-; cat made\n",
            "echo did%NAME:~0,0%-é-& type made\r\n",
        );
        terminals.write(1, typed).unwrap();
        let seen = wait_for(&events, String::new(), "did-é-");
        let seen = wait_for(&events, seen, "touge-42");
        assert!(dir.path().join("made").exists());
        terminals.resize(1, (120, 40)).unwrap();
        if cfg!(unix) {
            terminals.write(1, "stty size\n").unwrap();
            wait_for(&events, seen, "40 120");
        }

        terminals.close(1);
        wait_for_exit(&events);
        assert_eq!(terminals.write(1, "x"), Err(Error::NoTerminal));
        assert_eq!(terminals.resize(1, (80, 24)), Err(Error::NoTerminal));
    }

    #[test]
    fn a_task_has_one_terminal_and_forgets_it_when_the_shell_ends() {
        let dir = tempfile::tempdir().unwrap();
        let terminals = Terminals::default();
        let first = sh(&terminals, 1, dir.path());
        let second = sh(&terminals, 1, dir.path());
        let other = sh(&terminals, 2, dir.path());
        wait_for_exit(&first);

        let typed = line("echo still-$((1 + 1))\n", "echo still-%NAME:~0,0%2\r\n");
        terminals.write(1, typed).unwrap();
        wait_for(&second, String::new(), "still-2");
        terminals.write(1, line("exit\n", "exit\r\n")).unwrap();
        wait_for_exit(&second);
        assert_eq!(terminals.write(1, "x"), Err(Error::NoTerminal));

        terminals.close_all();
        wait_for_exit(&other);
    }

    #[test]
    fn keeps_a_cut_character_for_the_next_bytes() {
        let mut bytes = "aé".as_bytes()[..2].to_vec();
        assert_eq!(take_text(&mut bytes), "a");
        bytes.push("é".as_bytes()[1]);
        assert_eq!(take_text(&mut bytes), "é");
        let mut bytes = vec![b'a', 0xff, b'b'];
        assert_eq!(take_text(&mut bytes), "a\u{fffd}b");
        assert!(bytes.is_empty());
    }
}
