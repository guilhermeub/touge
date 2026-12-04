//! What a task changed, and which of the agent's steps changed it.

use std::collections::HashMap;
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::error::{Error, Result};
use crate::repo::{git, try_git};

/// The most lines of a file that are read at once to show around a hunk.
const MAX_CONTEXT: u32 = 200;

/// A snapshot of the task's files and the tool call that led to it, if any.
#[derive(Debug)]
pub struct Change {
    pub tool_call: Option<String>,
    pub snapshot: String,
}

/// One time that the agent was asked something, and the snapshots of the
/// task's files around it.
#[derive(Debug, Clone, PartialEq)]
pub struct Turn {
    pub prompt: String,
    pub start: String,
    /// Absent while the agent works on it.
    pub end: Option<String>,
    /// `Turn`, or something else that happened between two snapshots. For
    /// `Undo`, the user taking back some changes, `prompt` has the files, one on
    /// each line. For `Update`, it has the branch that was brought into the task.
    pub kind: StretchKind,
}

/// What the user takes back from the files of a task.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Undo {
    /// A part of the task's history.
    Part(Range),
    /// Some hunks of the whole task, as the review of `snapshot` shows them.
    Hunks {
        snapshot: String,
        hunks: Vec<String>,
    },
}

/// A part of what the task changed, to review by itself.
#[derive(Debug, Deserialize)]
pub struct Range {
    /// The snapshot before the part. Absent for the commit that the task started from.
    pub from: Option<String>,
    /// The last snapshot of the part.
    pub to: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum StretchKind {
    /// What the agent changed after being asked something.
    Turn,
    /// What changed between two turns: the user's own edits, mostly.
    Edits,
    /// What changed before Touge kept track of turns, or before the first one.
    Earlier,
    /// Changes that the user took back.
    Undo,
    /// What came from the repository's branch when it was brought into the task.
    Update,
}

/// A stretch of the task's history: a turn of the agent, or what changed
/// outside of one.
#[derive(Debug, PartialEq, Serialize)]
pub struct Stretch {
    pub kind: StretchKind,
    /// What the agent was asked, in a turn.
    pub prompt: Option<String>,
    /// The snapshot before it. Absent for the commit that the task started from.
    pub from: Option<String>,
    pub to: String,
    pub files: u32,
    pub added: u32,
    pub removed: u32,
    /// Whether the agent still works on it.
    pub running: bool,
}

/// The task's history as stretches, oldest first. `changes` and `turns` must
/// be in order, and `working` says whether the agent works now.
pub fn timeline(
    repo: &Path,
    changes: &[Change],
    turns: &[Turn],
    working: bool,
) -> Result<Vec<Stretch>> {
    // A turn may start or end before the first snapshot, at the commit that
    // the task started from.
    let known = |commit: &str| {
        let found = changes.iter().any(|change| change.snapshot == commit);
        found.then(|| commit.to_owned())
    };
    let stretch = |kind, prompt: Option<&str>, from: &Option<String>, to: &str| {
        let (files, added, removed) = match (from, changes.first()) {
            (from, _) if from.as_deref() == Some(to) => (0, 0, 0),
            (Some(from), _) => totals(repo, from, to)?,
            (None, Some(first)) if known(to).is_some() => {
                totals(repo, &format!("{}~", first.snapshot), to)?
            }
            _ => (0, 0, 0),
        };
        Ok::<_, Error>(Stretch {
            kind,
            prompt: prompt.map(Into::into),
            from: from.clone(),
            to: to.to_owned(),
            files,
            added,
            removed,
            running: false,
        })
    };

    let last = changes.last().map(|change| change.snapshot.clone());
    let mut stretches = Vec::new();
    let mut at: Option<String> = None;
    for (i, turn) in turns.iter().enumerate() {
        let start = known(&turn.start);
        if let Some(start) = start.as_deref().filter(|_| start != at) {
            let kind = match i {
                0 => StretchKind::Earlier,
                _ => StretchKind::Edits,
            };
            stretches.push(stretch(kind, None, &at, start)?);
        }
        // A turn without an end goes on until now.
        let end = turn.end.clone().or(last.clone());
        let end = end.as_deref().unwrap_or(&turn.start);
        let prompt = match turn.kind {
            StretchKind::Undo => None,
            _ => Some(turn.prompt.as_str()),
        };
        let mut this = stretch(turn.kind, prompt, &start, end)?;
        this.running = working && turn.end.is_none() && i + 1 == turns.len();
        stretches.push(this);
        at = known(end).or(start);
    }
    if let Some(last) = last.filter(|last| at.as_ref() != Some(last)) {
        let kind = match turns.is_empty() {
            true => StretchKind::Earlier,
            false => StretchKind::Edits,
        };
        stretches.push(stretch(kind, None, &at, &last)?);
    }
    Ok(stretches)
}

/// How many files and lines differ between two commits.
fn totals(repo: &Path, from: &str, to: &str) -> Result<(u32, u32, u32)> {
    let stat = git(repo, &["diff-tree", "-r", "-M", "--numstat", from, to])?;
    let mut totals = (0, 0, 0);
    for line in stat.lines() {
        let mut fields = line.split('\t');
        // A binary file has `-` for both.
        let mut count = || fields.next().and_then(|n| n.parse().ok()).unwrap_or(0);
        totals = (totals.0 + 1, totals.1 + count(), totals.2 + count());
    }
    Ok(totals)
}

/// The snapshots of a part of the task, and the commit that they are compared
/// with. Fails if the part is not made of the task's snapshots.
pub fn part<'a>(
    repo: &Path,
    changes: &'a [Change],
    range: &Range,
) -> Result<(String, &'a [Change])> {
    let position = |commit: &str| {
        let found = changes.iter().position(|change| change.snapshot == commit);
        found.ok_or(Error::Outdated)
    };
    let to = position(&range.to)?;
    let (base, first) = match &range.from {
        Some(from) => (from.clone(), position(from)? + 1),
        None => (
            git(repo, &["rev-parse", &format!("{}~", changes[0].snapshot)])?,
            0,
        ),
    };
    Ok((base, changes.get(first..=to).unwrap_or_default()))
}

/// A patch of some of what a task changed, to take it back from the files.
#[derive(Debug, PartialEq)]
pub struct Patch {
    pub text: Vec<u8>,
    /// The files that it changes, by their names after the change.
    pub files: Vec<String>,
}

/// The patch from `from` to `to`. With `only`, it has just the hunks with
/// these ids, as `hunks` names them between the same two commits.
pub fn patch(repo: &Path, from: &str, to: &str, only: Option<&[String]>) -> Result<Patch> {
    let diff = |format: &[&str]| {
        let command = [&["diff-tree", "-r", "-M"], format, &[from, to]].concat();
        let output = try_git(repo, &command)?;
        match output.status.success() {
            true => Ok(output.stdout),
            false => {
                let message = String::from_utf8_lossy(&output.stderr);
                Err(Error::Git(message.trim().to_owned()))
            }
        }
    };
    let names = names(&String::from_utf8_lossy(&diff(&["--name-status", "-z"])?));
    // Binary, so that a file that is not text can be put back too.
    let text = diff(&["-p", "-U3", "--inter-hunk-context=0", "--binary"])?;
    let Some(only) = only else {
        let mut files: Vec<String> = names.into_iter().map(|(_, file)| file).collect();
        files.dedup();
        return Ok(Patch { text, files });
    };

    let text = String::from_utf8_lossy(&text);
    let mut lines: Vec<&str> = text.split('\n').collect();
    lines.pop_if(|last| last.is_empty());
    let mut sections: Vec<Vec<&str>> = Vec::new();
    for line in lines {
        if line.starts_with("diff --git ") {
            sections.push(Vec::new());
        }
        if let Some(section) = sections.last_mut() {
            section.push(line);
        }
    }

    let mut chosen = Patch {
        text: Vec::new(),
        files: Vec::new(),
    };
    let mut seen = HashMap::new();
    for ((from, file), section) in names.iter().zip(sections) {
        let start = |line: &&str| line.starts_with("@@ ");
        let header = section.iter().position(start).unwrap_or(section.len());
        let (header, body) = section.split_at(header);
        let mut blocks: Vec<&[&str]> = Vec::new();
        let mut rest = body;
        while !rest.is_empty() {
            let next = rest[1..]
                .iter()
                .position(start)
                .map_or(rest.len(), |i| i + 1);
            blocks.push(&rest[..next]);
            rest = &rest[next..];
        }
        // The same ids as `hunks` gives: a file without lines is one hunk.
        let mut wanted = |block: &[&str]| {
            let id = id(file, &self::lines(block).pop().unwrap_or_default());
            let copies = seen.entry(id.clone()).or_insert(0);
            *copies += 1;
            only.contains(&format!("{id}-{copies}"))
        };
        let kept: Vec<&[&str]> = match blocks.is_empty() {
            true => wanted(&[]).then_some(&[][..]).into_iter().collect(),
            false => blocks
                .iter()
                .copied()
                .filter(|block| wanted(block))
                .collect(),
        };
        if kept.is_empty() {
            continue;
        }
        let whole = kept.len() == blocks.len().max(1);
        let mut out: Vec<String> = Vec::new();
        if whole || from == file {
            out.extend(header.iter().map(|line| (*line).to_owned()));
        } else if let Some(new) = header.iter().find(|line| line.starts_with("+++ ")) {
            // Some hunks of a renamed file: they are taken back where the file
            // is now, and it keeps its new name.
            out.push(new.replacen("+++ ", "--- ", 1).replacen("b/", "a/", 1));
            out.push((*new).to_owned());
        }
        out.extend(kept.concat().iter().map(|line| (*line).to_owned()));
        for line in out {
            chosen.text.extend(line.as_bytes());
            chosen.text.push(b'\n');
        }
        if chosen.files.last() != Some(file) {
            chosen.files.push(file.clone());
        }
    }
    Ok(chosen)
}

/// Takes a patch back from the files of a worktree: they become what they
/// were before it. Changes nothing unless all of it can be taken back.
pub fn take_back(worktree: &Path, patch: &Patch) -> Result<()> {
    let io = |e: std::io::Error| Error::Git(e.to_string());
    let temp = tempfile::tempdir().map_err(io)?;
    let file = temp.path().join("undo.patch");
    std::fs::write(&file, &patch.text).map_err(io)?;
    let file = file.to_string_lossy();
    let apply = |check: &[&str]| {
        let command = [&["apply", "-R", "--whitespace=nowarn"], check, &[&file]].concat();
        try_git(worktree, &command)
    };
    let checked = apply(&["--check"])?;
    if !checked.status.success() {
        return Err(Error::CannotUndo(blocking(&String::from_utf8_lossy(
            &checked.stderr,
        ))));
    }
    let applied = apply(&[])?;
    match applied.status.success() {
        true => Ok(()),
        false => {
            let message = String::from_utf8_lossy(&applied.stderr);
            Err(Error::Git(message.trim().to_owned()))
        }
    }
}

/// The files that git names when it refuses a patch, one on each line.
fn blocking(errors: &str) -> String {
    let mut files: Vec<&str> = Vec::new();
    for line in errors.lines() {
        let Some(rest) = line.strip_prefix("error: ") else {
            continue;
        };
        let file = match rest.strip_prefix("patch failed: ") {
            Some(place) => place.rsplit_once(':').map(|(file, _)| file),
            None => rest.split_once(": ").map(|(file, _)| file),
        };
        if let Some(file) = file.filter(|file| !files.contains(file)) {
            files.push(file);
        }
    }
    files.join("\n")
}

/// What the user sees when reviewing a task.
#[derive(Debug, Serialize)]
pub struct Review {
    pub hunks: Vec<Hunk>,
    /// The ids of the hunks that the user has reviewed.
    pub reviewed: Vec<String>,
    /// Not sent to the agent yet.
    pub comments: Vec<Comment>,
    /// The last snapshot, if the task has changed anything.
    pub snapshot: Option<String>,
    /// The repository's current branch, which an approved task goes to.
    pub target: Option<String>,
    /// The files that cannot be merged into it without help.
    pub conflicts: Vec<String>,
    /// The task's folder, which the paths of the agent's steps start with.
    pub root: String,
    /// The ids of the comments whose line is in its file as the user commented
    /// on it, changed by the task or not.
    pub standing: Vec<i64>,
}

/// The user's comment on a line of the diff.
#[derive(Debug, PartialEq, Serialize, Deserialize)]
pub struct Comment {
    #[serde(default)]
    pub id: i64,
    pub file: String,
    pub line: u32,
    /// The line number is from before the task.
    pub removed: bool,
    /// The line itself, because its number changes when the agent goes on.
    /// Line 0 with no code is a comment on the whole file.
    pub code: String,
    pub text: String,
    /// Whether the agent has been sent it.
    #[serde(default)]
    pub sent: bool,
    /// Whether the user is done with it. Only the user says so.
    #[serde(default)]
    pub resolved: bool,
    /// What the agent answered and what the user said after that, oldest first.
    #[serde(default)]
    pub replies: Vec<Reply>,
}

/// What was said under a comment after it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Reply {
    pub id: i64,
    /// Whether the agent wrote it, and not the user.
    pub agent: bool,
    pub text: String,
    /// Whether the agent has been sent it. Its own replies always are.
    pub sent: bool,
}

/// A part of a file that changed, with some lines around it. Has no lines if
/// git shows none, as with binary and renamed files.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Hunk {
    /// Depends only on the content, so it changes when the hunk does.
    pub id: String,
    pub file: String,
    /// The file's earlier name, if it was renamed.
    pub from: Option<String>,
    /// The last tool call that changed these lines. `None` if it was something
    /// else, such as an edit by the user.
    pub step: Option<String>,
    pub lines: Vec<Line>,
}

/// Removed lines have no new number, and added lines have no old one.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Line {
    pub old: Option<u32>,
    pub new: Option<u32>,
    pub text: String,
}

/// Some lines of a file, as a snapshot has them.
#[derive(Debug, PartialEq, Serialize)]
pub struct Context {
    pub lines: Vec<String>,
    /// Whether the file goes on after these lines.
    pub more: bool,
}

/// The lines `from` to `to` of a file in a snapshot, counted from 1. This is
/// what the diff leaves out around a hunk.
pub fn context(repo: &Path, snapshot: &str, file: &str, from: u32, to: u32) -> Result<Context> {
    let to = to.min(from.saturating_add(MAX_CONTEXT - 1));
    let output = try_git(repo, &["cat-file", "blob", &format!("{snapshot}:{file}")])?;
    if !output.status.success() {
        let message = String::from_utf8_lossy(&output.stderr);
        return Err(Error::Git(message.trim().to_owned()));
    }
    let text = String::from_utf8_lossy(&output.stdout);
    let mut rest = text.lines().skip(from.saturating_sub(1) as usize);
    let count = (to + 1).saturating_sub(from.max(1)) as usize;
    let lines = rest.by_ref().take(count).map(str::to_owned).collect();
    Ok(Context {
        lines,
        more: rest.next().is_some(),
    })
}

/// The ids of the comments whose line a snapshot still has, with the same
/// number and text. Not the ones on removed lines or on whole files, which have
/// no line of the snapshot.
pub fn standing(repo: &Path, snapshot: &str, comments: &[Comment]) -> Vec<i64> {
    let mut files: HashMap<&str, Option<String>> = HashMap::new();
    let on_a_line = comments.iter().filter(|c| !c.removed && c.line > 0);
    let stands = on_a_line.filter(|comment| {
        let text = files.entry(&comment.file).or_insert_with(|| {
            let blob = format!("{snapshot}:{}", comment.file);
            let output = try_git(repo, &["cat-file", "blob", &blob]).ok()?;
            let text = String::from_utf8_lossy(&output.stdout).into_owned();
            output.status.success().then_some(text)
        });
        let line = text
            .as_ref()
            .and_then(|text| text.lines().nth(comment.line as usize - 1));
        line == Some(comment.code.as_str())
    });
    stands.map(|comment| comment.id).collect()
}

/// Where the task's branch left the repository's current branch. This moves when
/// one of them is merged into the other.
pub fn base(repo: &Path, branch: &str) -> Result<String> {
    base_of(repo, &format!("refs/heads/{branch}"))
}

/// Where `commit` left the repository's current branch.
pub fn base_of(repo: &Path, commit: &str) -> Result<String> {
    git(repo, &["merge-base", "HEAD", commit])
}

/// Compares the last snapshot with `base`. `changes` must be in order.
pub fn hunks(repo: &Path, base: &str, changes: &[Change]) -> Result<Vec<Hunk>> {
    let (Some(first), Some(last)) = (changes.first(), changes.last()) else {
        return Ok(Vec::new());
    };
    let start = git(repo, &["rev-parse", &format!("{}~", first.snapshot)])?;
    let diff = |format: &[&str]| {
        let command = [&["diff-tree", "-r", "-M"], format, &[base, &last.snapshot]];
        git(repo, &command.concat())
    };
    let names = names(&diff(&["--name-status", "-z"])?);
    let patch = diff(&["-p", "-U3", "--inter-hunk-context=0"])?;
    let history = History {
        repo,
        range: format!("{base}..{}", last.snapshot),
        starts_at_base: start == base,
        order: changes
            .iter()
            .enumerate()
            .map(|(i, change)| (change.snapshot.as_str(), i))
            .collect(),
    };

    let mut hunks = Vec::new();
    let mut seen = HashMap::new();
    for ((from, file), patch) in names.iter().zip(files(&patch)) {
        let mut parts = lines(&patch);
        if parts.is_empty() {
            parts.push(Vec::new());
        }
        let authors = history.authors(from, file, &parts);
        for (lines, author) in parts.into_iter().zip(authors) {
            let id = id(file, &lines);
            let copies = seen.entry(id.clone()).or_insert(0);
            *copies += 1;
            hunks.push(Hunk {
                id: format!("{id}-{copies}"),
                file: file.clone(),
                from: (from != file).then(|| from.clone()),
                step: author.and_then(|i| changes[i].tool_call.clone()),
                lines,
            });
        }
    }
    Ok(hunks)
}

/// The old and new name of each changed file, in the order of the patch.
fn names(status: &str) -> Vec<(String, String)> {
    let mut names = Vec::new();
    let mut fields = status.split_terminator('\0');
    while let (Some(kind), Some(from)) = (fields.next(), fields.next()) {
        let renamed = kind.starts_with(['R', 'C']);
        let to = if renamed { fields.next() } else { None };
        let pair = (from.to_owned(), to.unwrap_or(from).to_owned());
        // Git shows a file that became a link as one removed and one added.
        if kind == "T" {
            names.push(pair.clone());
        }
        names.push(pair);
    }
    names
}

/// Splits a patch into the lines of each file. No line of a file's content can
/// look like the header, because those start with a space, a sign or a backslash.
fn files(patch: &str) -> Vec<Vec<&str>> {
    let mut files: Vec<Vec<&str>> = Vec::new();
    for line in patch.split('\n') {
        if line.starts_with("diff --git ") {
            files.push(Vec::new());
        } else if let Some(file) = files.last_mut() {
            file.push(line);
        }
    }
    files
}

/// The lines of each hunk in a file's patch.
fn lines(patch: &[&str]) -> Vec<Vec<Line>> {
    let mut hunks: Vec<Vec<Line>> = Vec::new();
    let (mut old, mut new) = (0, 0);
    for line in patch {
        if let Some(header) = line.strip_prefix("@@ ") {
            let mut starts = header.split(' ').map(|range| {
                let start = range[1..].split(',').next().unwrap_or_default();
                start.parse().unwrap_or(0)
            });
            old = starts.next().unwrap_or(0);
            new = starts.next().unwrap_or(0);
            hunks.push(Vec::new());
            continue;
        }
        let Some(hunk) = hunks.last_mut() else {
            continue;
        };
        let Some(sign @ (' ' | '+' | '-')) = line.chars().next() else {
            continue;
        };
        let line = Line {
            old: (sign != '+').then_some(old),
            new: (sign != '-').then_some(new),
            text: line[1..].to_owned(),
        };
        old += u32::from(line.old.is_some());
        new += u32::from(line.new.is_some());
        hunk.push(line);
    }
    hunks
}

/// FNV-1a, because ids are stored and the standard hash may change.
fn id(file: &str, lines: &[Line]) -> String {
    let mut text = file.to_owned();
    for line in lines {
        text.push(match (line.old, line.new) {
            (None, _) => '+',
            (_, None) => '-',
            _ => ' ',
        });
        text.push_str(&line.text);
        text.push('\n');
    }
    let hash = text.bytes().fold(0xcbf2_9ce4_8422_2325, |hash: u64, byte| {
        (hash ^ u64::from(byte)).wrapping_mul(0x100_0000_01b3)
    });
    format!("{hash:016x}")
}

struct History<'a> {
    repo: &'a Path,
    range: String,
    /// Git can only tell who removed a line if the snapshots start at the base.
    starts_at_base: bool,
    /// The position of each snapshot.
    order: HashMap<&'a str, usize>,
}

impl History<'_> {
    /// The position of the last snapshot that changed each hunk.
    fn authors(&self, from: &str, file: &str, hunks: &[Vec<Line>]) -> Vec<Option<usize>> {
        let has = |wanted: fn(&Line) -> bool| hunks.iter().flatten().any(wanted);
        let added = match has(|line| line.old.is_none()) {
            true => self.blame(&[], file),
            false => HashMap::new(),
        };
        let removed = match self.starts_at_base && has(|line| line.new.is_none()) {
            true => self.blame(&["--reverse"], from),
            false => HashMap::new(),
        };
        let author = |line: &Line| match (line.old, line.new) {
            (None, Some(new)) => self.order.get(added.get(&new)?.as_str()).copied(),
            // Here git gives the last snapshot that still had the line.
            (Some(old), None) => {
                let before = self.order.get(removed.get(&old)?.as_str());
                Some(before.map_or(0, |i| i + 1)).filter(|i| *i < self.order.len())
            }
            _ => None,
        };
        hunks
            .iter()
            .map(|lines| {
                let author = lines.iter().filter_map(author).max();
                author.or_else(|| self.last_change(file))
            })
            .collect()
    }

    /// The snapshot behind each line of a file. Empty if git cannot tell.
    fn blame(&self, options: &[&str], file: &str) -> HashMap<u32, String> {
        // A file with revisions to ignore may be configured but missing.
        let blame = ["-c", "blame.ignoreRevsFile=", "blame", "--incremental"];
        let command = [&blame, options, &[&self.range, "--", file]].concat();
        let output = git(self.repo, &command).unwrap_or_default();
        let mut authors = HashMap::new();
        let mut starts = true;
        for line in output.lines() {
            if starts {
                let mut fields = line.split(' ');
                let snapshot = fields.next().unwrap_or_default();
                let mut numbers = fields.skip(1).map(|n| n.parse().unwrap_or(0));
                let first: u32 = numbers.next().unwrap_or(0);
                let count = numbers.next().unwrap_or(0);
                authors.extend((first..first + count).map(|n| (n, snapshot.to_owned())));
            }
            starts = line.starts_with("filename ");
        }
        authors
    }

    fn last_change(&self, file: &str) -> Option<usize> {
        let log = ["--literal-pathspecs", "log", "-1", "--format=%H"];
        let command = [&log[..], &[&self.range, "--", file]].concat();
        let snapshot = git(self.repo, &command).ok()?;
        self.order.get(snapshot.as_str()).copied()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::worktree::{self, snapshot};

    #[test]
    fn takes_back_a_part_of_what_a_task_changed() {
        let dir = tempfile::tempdir().unwrap();
        let root = tempfile::tempdir().unwrap();
        let repo = worktree::tests::repo(dir.path());
        let (path, branch) = worktree::create(&repo, root.path(), "x").unwrap();
        let read = |file: &str| std::fs::read_to_string(path.join(file)).ok();
        let write = |file: &str, text: &str| std::fs::write(path.join(file), text).unwrap();
        let save = || snapshot(&path, &branch).unwrap().unwrap();
        let numbers = |changed: &[(u32, &str)]| {
            let line = |n: u32| match changed.iter().find(|(at, _)| *at == n) {
                Some((_, text)) => format!("{text}\n"),
                None => format!("{n}\n"),
            };
            (1..=30).map(line).collect::<String>()
        };

        write("long.txt", &numbers(&[]));
        write("old.txt", "kept\n");
        let s1 = save();
        // One turn: two far hunks in a file, a new file, a binary one and a deleted one.
        write("long.txt", &numbers(&[(2, "two"), (28, "twenty-eight")]));
        write("new.txt", "new\n");
        std::fs::write(path.join("data.bin"), [0u8, 159, 146, 150, 10]).unwrap();
        std::fs::remove_file(path.join("a.txt")).unwrap();
        let s2 = save();
        // Then the user changes another part of the same file.
        write(
            "long.txt",
            &numbers(&[(2, "two"), (15, "fifteen"), (28, "twenty-eight")]),
        );
        let s3 = save();

        // The whole turn, with the later edit left as it is.
        let turn = patch(&repo.path, &s1, &s2, None).unwrap();
        assert_eq!(turn.files, ["a.txt", "data.bin", "long.txt", "new.txt"]);
        take_back(&path, &turn).unwrap();
        assert_eq!(read("long.txt").unwrap(), numbers(&[(15, "fifteen")]));
        assert_eq!(read("a.txt").as_deref(), Some("a\n"));
        assert_eq!(
            (read("new.txt"), path.join("data.bin").exists()),
            (None, false)
        );
        assert_eq!(read("old.txt").as_deref(), Some("kept\n"));
        let s4 = save();

        // Taking it back can be taken back, binary file included.
        take_back(&path, &patch(&repo.path, &s3, &s4, None).unwrap()).unwrap();
        assert_eq!(save_tree(&path, &branch), tree(&repo.path, &s3));
        assert_eq!(
            std::fs::read(path.join("data.bin")).unwrap(),
            [0u8, 159, 146, 150, 10]
        );
        let s5 = worktree::last_snapshot(&path, &branch).unwrap();

        // One hunk of the file, by the id that the review gives it.
        let changes: Vec<Change> = [&s2, &s3, &s4, &s5]
            .map(|snapshot| Change {
                tool_call: None,
                snapshot: snapshot.clone(),
            })
            .into();
        let all = hunks(&repo.path, &s1, &changes).unwrap();
        let of = |text: &str| {
            let has = |hunk: &&Hunk| hunk.lines.iter().any(|line| line.text == text);
            vec![all.iter().find(has).unwrap().id.clone()]
        };
        let one = patch(&repo.path, &s1, &s5, Some(&of("twenty-eight"))).unwrap();
        assert_eq!(one.files, ["long.txt"]);
        take_back(&path, &one).unwrap();
        assert_eq!(
            read("long.txt").unwrap(),
            numbers(&[(2, "two"), (15, "fifteen")])
        );
        // A deleted file is one hunk, and comes back whole.
        take_back(&path, &patch(&repo.path, &s1, &s5, Some(&of("a"))).unwrap()).unwrap();
        assert_eq!(read("a.txt").as_deref(), Some("a\n"));
        let unknown = patch(&repo.path, &s1, &s5, Some(&["nothing-1".into()])).unwrap();
        assert!(unknown.text.is_empty() && unknown.files.is_empty());

        // Lines that changed again cannot be taken back, and nothing is touched.
        write("long.txt", &numbers(&[(2, "TWO"), (15, "fifteen")]));
        write("new.txt", "new\nand more\n");
        let before = (read("long.txt"), read("new.txt"));
        let refused = take_back(&path, &patch(&repo.path, &s1, &s2, None).unwrap());
        let Err(Error::CannotUndo(files)) = refused else {
            panic!("{refused:?}");
        };
        assert!(files.lines().any(|file| file == "long.txt"), "{files}");
        assert_eq!((read("long.txt"), read("new.txt")), before);
    }

    #[test]
    fn takes_back_some_hunks_of_a_renamed_file_where_it_is_now() {
        let dir = tempfile::tempdir().unwrap();
        let root = tempfile::tempdir().unwrap();
        let repo = worktree::tests::repo(dir.path());
        let (path, branch) = worktree::create(&repo, root.path(), "x").unwrap();
        let text = |changed: &[u32]| {
            let line = |n: u32| match changed.contains(&n) {
                true => format!("changed {n}\n"),
                false => format!("{n}\n"),
            };
            (1..=30).map(line).collect::<String>()
        };
        std::fs::write(path.join("before.txt"), text(&[])).unwrap();
        let s1 = snapshot(&path, &branch).unwrap().unwrap();
        std::fs::remove_file(path.join("before.txt")).unwrap();
        std::fs::write(path.join("after it.txt"), text(&[3, 27])).unwrap();
        let s2 = snapshot(&path, &branch).unwrap().unwrap();
        let changes = [Change {
            tool_call: None,
            snapshot: s2.clone(),
        }];
        let all = hunks(&repo.path, &s1, &changes).unwrap();
        assert_eq!((all.len(), all[0].from.as_deref()), (2, Some("before.txt")));

        let first = patch(&repo.path, &s1, &s2, Some(&[all[0].id.clone()])).unwrap();
        take_back(&path, &first).unwrap();
        let now = std::fs::read_to_string(path.join("after it.txt")).unwrap();
        assert_eq!(now, text(&[27]));
        assert!(!path.join("before.txt").exists());

        // Every hunk of it: the name goes back too.
        std::fs::write(path.join("after it.txt"), text(&[3, 27])).unwrap();
        let ids: Vec<String> = all.iter().map(|hunk| hunk.id.clone()).collect();
        take_back(&path, &patch(&repo.path, &s1, &s2, Some(&ids)).unwrap()).unwrap();
        let back = std::fs::read_to_string(path.join("before.txt")).unwrap();
        assert_eq!(back, text(&[]));
        assert!(!path.join("after it.txt").exists());
    }

    /// Git for Windows keeps LF in the repository and writes CRLF to the files.
    #[test]
    fn takes_back_changes_of_files_with_windows_line_endings() {
        let dir = tempfile::tempdir().unwrap();
        let root = tempfile::tempdir().unwrap();
        let repo = worktree::tests::repo(dir.path());
        git(&repo.path, &["config", "core.autocrlf", "true"]).unwrap();
        let (path, branch) = worktree::create(&repo, root.path(), "x").unwrap();
        let text = |changed: &[u32]| {
            let line = |n: u32| match changed.contains(&n) {
                true => format!("changed {n}\r\n"),
                false => format!("{n}\r\n"),
            };
            (1..=30).map(line).collect::<String>()
        };
        let read = |file: &str| std::fs::read_to_string(path.join(file)).ok();
        std::fs::write(path.join("long.txt"), text(&[])).unwrap();
        let s1 = snapshot(&path, &branch).unwrap().unwrap();
        std::fs::write(path.join("long.txt"), text(&[3, 27])).unwrap();
        std::fs::write(path.join("new.txt"), "new\r\n").unwrap();
        let s2 = snapshot(&path, &branch).unwrap().unwrap();
        // The user changes another part afterwards.
        std::fs::write(path.join("long.txt"), text(&[3, 15, 27])).unwrap();

        // One hunk, as when a change of the review is discarded.
        let changes = [Change {
            tool_call: None,
            snapshot: s2.clone(),
        }];
        let all = hunks(&repo.path, &s1, &changes).unwrap();
        let long: Vec<String> = all
            .iter()
            .filter(|hunk| hunk.file == "long.txt")
            .map(|hunk| hunk.id.clone())
            .collect();
        assert_eq!(long.len(), 2);
        let first = patch(&repo.path, &s1, &s2, Some(&long[..1])).unwrap();
        take_back(&path, &first).unwrap();
        assert_eq!(read("long.txt").unwrap(), text(&[15, 27]));

        // The rest of the turn.
        std::fs::write(path.join("long.txt"), text(&[3, 15, 27])).unwrap();
        take_back(&path, &patch(&repo.path, &s1, &s2, None).unwrap()).unwrap();
        assert_eq!(read("long.txt").unwrap(), text(&[15]));
        assert_eq!(read("new.txt"), None);
    }

    /// The tree of a commit.
    fn tree(repo: &Path, commit: &str) -> String {
        git(repo, &["rev-parse", &format!("{commit}^{{tree}}")]).unwrap()
    }

    /// The tree of the files as they are now.
    fn save_tree(path: &Path, branch: &str) -> String {
        let _ = snapshot(path, branch).unwrap();
        tree(path, &worktree::last_snapshot(path, branch).unwrap())
    }

    #[test]
    fn tells_the_turns_of_a_task_from_what_changed_outside_them() {
        let dir = tempfile::tempdir().unwrap();
        let root = tempfile::tempdir().unwrap();
        let repo = worktree::tests::repo(dir.path());
        let (path, branch) = worktree::create(&repo, root.path(), "x").unwrap();
        let origin = worktree::last_snapshot(&path, &branch).unwrap();
        let mut changes = Vec::new();
        let mut write = |file: &str, text: &str| {
            std::fs::write(path.join(file), text).unwrap();
            let snapshot = snapshot(&path, &branch).unwrap().unwrap();
            changes.push(Change {
                tool_call: None,
                snapshot: snapshot.clone(),
            });
            snapshot
        };
        let turn = |prompt: &str, start: &str, end: Option<&str>| Turn {
            prompt: prompt.into(),
            start: start.into(),
            end: end.map(Into::into),
            kind: StretchKind::Turn,
        };

        // A turn that changed nothing, asked before anything had changed.
        let idle = [turn("zero", &origin, Some(&origin))];
        let found = timeline(&repo.path, &[], &idle, false).unwrap();
        assert_eq!(found.len(), 1);
        assert_eq!((found[0].kind, found[0].files), (StretchKind::Turn, 0));

        let s1 = write("n.txt", "n\n");
        let s2 = write("b.txt", "b\nb\n");
        let s3 = write("c.txt", "c\n");
        let s4 = write("b.txt", "b\n");
        let turns = [turn("one", &s1, Some(&s2)), turn("two", &s3, None)];

        let found = timeline(&repo.path, &changes, &turns, true).unwrap();
        let shape: Vec<_> = found
            .iter()
            .map(|s| {
                (
                    s.kind,
                    s.prompt.as_deref(),
                    s.from.as_deref(),
                    s.to.as_str(),
                )
            })
            .collect();
        assert_eq!(
            shape,
            [
                (StretchKind::Earlier, None, None, s1.as_str()),
                (
                    StretchKind::Turn,
                    Some("one"),
                    Some(s1.as_str()),
                    s2.as_str()
                ),
                (StretchKind::Edits, None, Some(s2.as_str()), s3.as_str()),
                (
                    StretchKind::Turn,
                    Some("two"),
                    Some(s3.as_str()),
                    s4.as_str()
                ),
            ]
        );
        let counts: Vec<_> = found
            .iter()
            .map(|s| (s.files, s.added, s.removed))
            .collect();
        assert_eq!(counts, [(1, 1, 0), (1, 2, 0), (1, 1, 0), (1, 0, 1)]);
        assert_eq!(found.iter().filter(|s| s.running).count(), 1);
        assert!(found[3].running);

        // What the user took back is told from their other edits.
        let mut again = |file: &str, text: &str| {
            std::fs::write(path.join(file), text).unwrap();
            let snapshot = snapshot(&path, &branch).unwrap().unwrap();
            changes.push(Change {
                tool_call: None,
                snapshot: snapshot.clone(),
            });
            snapshot
        };
        let s5 = again("c.txt", "c\nmine\n");
        let s6 = again("b.txt", "b\nb\n");
        let undo = Turn {
            kind: StretchKind::Undo,
            ..turn("b.txt", &s5, Some(&s6))
        };
        let marks = [
            turn("one", &s1, Some(&s2)),
            turn("two", &s3, Some(&s4)),
            undo,
        ];
        let found = timeline(&repo.path, &changes, &marks, false).unwrap();
        let kinds: Vec<_> = found
            .iter()
            .map(|s| (s.kind, s.prompt.as_deref()))
            .collect();
        assert_eq!(
            kinds[3..],
            [
                (StretchKind::Turn, Some("two")),
                (StretchKind::Edits, None),
                (StretchKind::Undo, None),
            ]
        );
        assert_eq!(
            (found[5].from.as_deref(), found[5].to.as_str()),
            (Some(s5.as_str()), s6.as_str())
        );

        // Without turns, as in a task from before Touge kept them.
        let found = timeline(&repo.path, &changes, &[], false).unwrap();
        assert_eq!(found.len(), 1);
        assert_eq!((found[0].kind, found[0].files), (StretchKind::Earlier, 3));

        let files = |from: Option<&String>, to: &String| {
            let range = Range {
                from: from.cloned(),
                to: to.clone(),
            };
            let (base, part) = part(&repo.path, &changes, &range).unwrap();
            let hunks = hunks(&repo.path, &base, part).unwrap();
            hunks.into_iter().map(|hunk| hunk.file).collect::<Vec<_>>()
        };
        assert_eq!(files(Some(&s2), &s3), ["c.txt"]);
        assert_eq!(files(Some(&s1), &s4), ["b.txt", "c.txt"]);
        assert_eq!(files(None, &s2), ["b.txt", "n.txt"]);
        assert!(files(Some(&s3), &s3).is_empty());
        let unknown = Range {
            from: None,
            to: origin,
        };
        assert_eq!(
            part(&repo.path, &changes, &unknown).unwrap_err(),
            Error::Outdated
        );
    }

    #[test]
    fn links_each_hunk_to_the_last_step_that_changed_it() {
        let dir = tempfile::tempdir().unwrap();
        let root = tempfile::tempdir().unwrap();
        let repo = worktree::tests::repo(dir.path());
        let numbers = |changes: &[(usize, &str)]| {
            let mut lines: Vec<String> = (1..=40).map(|n| n.to_string()).collect();
            for (line, text) in changes {
                lines[line - 1] = (*text).to_owned();
            }
            lines.join("\n") + "\n"
        };
        for (file, text) in [
            ("n.txt", numbers(&[])),
            ("gone.txt", "x\n".into()),
            ("old é.txt", numbers(&[])),
        ] {
            std::fs::write(dir.path().join(file), text).unwrap();
        }
        git(dir.path(), &["add", "."]).unwrap();
        let identity = ["-c", "user.name=t", "-c", "user.email=t@t"];
        git(
            dir.path(),
            &[&identity[..], &["commit", "-m", "b"]].concat(),
        )
        .unwrap();
        let (path, branch) = worktree::create(&repo, root.path(), "x").unwrap();
        let write = |file: &str, text: &str| std::fs::write(path.join(file), text).unwrap();
        let mut changes = Vec::new();
        let mut step = |tool_call: Option<&str>| {
            changes.push(Change {
                tool_call: tool_call.map(Into::into),
                snapshot: snapshot(&path, &branch).unwrap().unwrap(),
            });
        };

        write("n.txt", &numbers(&[(2, "two"), (20, "twenty")]));
        step(Some("one"));
        // Without the last line.
        let shorter = numbers(&[(2, "TWO"), (20, "twenty")]);
        write("n.txt", shorter.strip_suffix("40\n").unwrap());
        std::fs::rename(path.join("old é.txt"), path.join("new é.txt")).unwrap();
        step(Some("two"));
        std::fs::remove_file(path.join("gone.txt")).unwrap();
        write("image", "\0");
        step(None);

        let base = base(&repo.path, &branch).unwrap();
        let hunks = hunks(&repo.path, &base, &changes).unwrap();

        let found: Vec<_> = hunks
            .iter()
            .map(|hunk| (hunk.file.as_str(), hunk.step.as_deref(), hunk.lines.len()))
            .collect();
        assert_eq!(
            found,
            [
                ("gone.txt", None, 1),
                ("image", None, 0),
                ("n.txt", Some("two"), 6),
                ("n.txt", Some("one"), 8),
                ("n.txt", Some("two"), 4),
                ("new é.txt", Some("two"), 0),
            ]
        );
        assert_eq!(hunks[5].from.as_deref(), Some("old é.txt"));

        let last = &changes.last().unwrap().snapshot;
        let read = |from, to| context(&repo.path, last, "n.txt", from, to).unwrap();
        assert_eq!(
            (read(1, 3).lines, read(1, 3).more),
            (vec!["1".to_owned(), "TWO".into(), "3".into()], true)
        );
        assert_eq!(
            (read(38, 60).lines, read(38, 60).more),
            (vec!["38".to_owned(), "39".into()], false)
        );
        assert_eq!(read(1, 1000).lines.len(), 39);
        assert!(read(50, 60).lines.is_empty());
        assert!(context(&repo.path, last, "gone.txt", 1, 3).is_err());
        let comment = |id, file: &str, line, removed, code: &str| Comment {
            id,
            file: file.into(),
            line,
            removed,
            code: code.into(),
            text: String::new(),
            sent: false,
            resolved: false,
            replies: Vec::new(),
        };
        let comments = [
            comment(1, "n.txt", 3, false, "3"),
            comment(2, "n.txt", 3, false, "three"),
            comment(3, "n.txt", 3, true, "3"),
            comment(4, "n.txt", 0, false, ""),
            comment(5, "gone.txt", 1, false, "x"),
            comment(6, "n.txt", 90, false, "90"),
        ];
        assert_eq!(standing(&repo.path, last, &comments), [1]);
        let line = |old, new, text: &str| Line {
            old,
            new,
            text: text.into(),
        };
        assert_eq!(
            hunks[2].lines[..3],
            [
                line(Some(1), Some(1), "1"),
                line(Some(2), None, "2"),
                line(None, Some(2), "TWO"),
            ]
        );
    }
}
