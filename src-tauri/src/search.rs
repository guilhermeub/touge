//! Finds text in the files of a task's worktree. See ADR 0013.

use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::error::{Error, Result};
use crate::repo::try_git;

/// More matches than this are not useful to read, and a query such as `e`
/// would otherwise send megabytes to the screen.
const MAX_MATCHES: usize = 1000;
/// A file with more matches than this shows the first ones.
const MAX_PER_FILE: usize = 100;
/// The part of a long line that is shown.
const MAX_LINE: usize = 400;

#[derive(Debug, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Query {
    pub text: String,
    pub match_case: bool,
    pub whole_word: bool,
    /// Whether `text` is a POSIX extended regular expression.
    pub regex: bool,
    /// Searches only these files, if given.
    pub files: Option<Vec<String>>,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct Match {
    pub file: String,
    pub line: u32,
    /// Where the first match of the line starts, from 1, in the UTF-16 units
    /// that the editor counts.
    pub column: u32,
    /// The line. A long one is cut after `MAX_LINE` characters.
    pub text: String,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct Found {
    pub matches: Vec<Match>,
    /// Whether there may be more matches than these.
    pub more: bool,
}

/// The lines that match, in the files that git tracks or would track.
pub fn search(worktree: &Path, query: &Query) -> Result<Found> {
    if query.text.is_empty() {
        return Ok(Found {
            matches: Vec::new(),
            more: false,
        });
    }
    let per_file = MAX_PER_FILE.to_string();
    let mut args = vec![
        "grep",
        "-n",
        "--column",
        "-I",
        "-z",
        "--untracked",
        "-m",
        &per_file,
    ];
    if !query.match_case {
        args.push("-i");
    }
    if query.whole_word {
        args.push("-w");
    }
    args.push(if query.regex { "-E" } else { "-F" });
    args.extend(["-e", &query.text, "--"]);
    // Literal, so that a file name is never read as a pattern.
    let only: Vec<String> = query
        .files
        .iter()
        .flatten()
        .map(|file| format!(":(top,literal){file}"))
        .collect();
    if query.files.is_some() && only.is_empty() {
        return Ok(Found {
            matches: Vec::new(),
            more: false,
        });
    }
    args.extend(only.iter().map(String::as_str));

    let output = try_git(worktree, &args)?;
    // 1 means that nothing matched.
    if !output.status.success() && output.status.code() != Some(1) {
        let message = String::from_utf8_lossy(&output.stderr);
        let message = message.trim().trim_start_matches("fatal: ");
        return Err(match query.regex {
            true => Error::Pattern(message.to_owned()),
            false => Error::Git(message.to_owned()),
        });
    }
    let text = String::from_utf8_lossy(&output.stdout);
    let mut matches: Vec<Match> = text.lines().filter_map(parse).collect();
    // Git does not say whether a file had more than it was asked for.
    let cut = matches
        .chunk_by(|a, b| a.file == b.file)
        .any(|file| file.len() == MAX_PER_FILE);
    let more = cut || matches.len() > MAX_MATCHES;
    matches.truncate(MAX_MATCHES);
    Ok(Found { matches, more })
}

/// One line of `git grep -z`: file, line and column end with a NUL.
fn parse(line: &str) -> Option<Match> {
    let mut parts = line.splitn(4, '\0');
    let (file, number, column, text) = (parts.next()?, parts.next()?, parts.next()?, parts.next()?);
    // Git counts bytes.
    let before = text.get(..column.parse::<usize>().ok()?.checked_sub(1)?)?;
    Some(Match {
        file: file.to_owned(),
        line: number.parse().ok()?,
        column: before.encode_utf16().count() as u32 + 1,
        text: text.chars().take(MAX_LINE).collect(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::worktree::tests::repo;

    fn find(dir: &Path, query: Query) -> Vec<(String, u32, u32)> {
        let found = search(dir, &query).unwrap();
        found
            .matches
            .into_iter()
            .map(|m| (m.file, m.line, m.column))
            .collect()
    }

    fn text(text: &str) -> Query {
        Query {
            text: text.into(),
            ..Default::default()
        }
    }

    #[test]
    fn finds_text_in_tracked_and_new_files_but_not_in_ignored_ones() {
        let dir = tempfile::tempdir().unwrap();
        repo(dir.path());
        let write = |name: &str, text: &str| std::fs::write(dir.path().join(name), text).unwrap();
        write(".gitignore", "ignored.txt\n");
        write("new file.txt", "one\nção Total(x)\n");
        write("ignored.txt", "total\n");
        write("data.bin", "total\0\n");
        std::fs::create_dir(dir.path().join("src")).unwrap();
        write("src/a.rs", "let total = subtotal;\nTOTAL\n");

        let all = find(dir.path(), text("total"));
        let new = ("new file.txt".to_owned(), 2, 5);
        assert_eq!(
            all,
            [
                new.clone(),
                ("src/a.rs".into(), 1, 5),
                ("src/a.rs".into(), 2, 1)
            ]
        );
        let exact = Query {
            match_case: true,
            ..text("total")
        };
        assert_eq!(find(dir.path(), exact), [("src/a.rs".into(), 1, 5)]);
        let word = Query {
            whole_word: true,
            match_case: true,
            ..text("total")
        };
        assert_eq!(find(dir.path(), word), [("src/a.rs".into(), 1, 5)]);
        // Not a pattern unless asked.
        assert_eq!(
            find(dir.path(), text("Total(x)")),
            std::slice::from_ref(&new)
        );
        let pattern = Query {
            regex: true,
            ..text("^(one|TOTAL)$")
        };
        assert_eq!(
            find(dir.path(), pattern),
            [("new file.txt".into(), 1, 1), ("src/a.rs".into(), 2, 1)]
        );
        let only = Query {
            files: Some(vec!["new file.txt".into()]),
            ..text("total")
        };
        assert_eq!(find(dir.path(), only), [new]);
        let none = Query {
            files: Some(Vec::new()),
            ..text("total")
        };
        assert_eq!(find(dir.path(), none), []);
        assert_eq!(find(dir.path(), text("")), []);
        assert_eq!(find(dir.path(), text("nowhere")), []);

        let broken = Query {
            regex: true,
            ..text("(")
        };
        assert!(matches!(
            search(dir.path(), &broken),
            Err(Error::Pattern(_))
        ));
    }

    #[test]
    fn stops_at_a_number_of_matches() {
        let dir = tempfile::tempdir().unwrap();
        repo(dir.path());
        for file in 0..12 {
            std::fs::write(dir.path().join(format!("{file}.txt")), "x\n".repeat(150)).unwrap();
        }
        let found = search(dir.path(), &text("x")).unwrap();
        // A hundred of each file, and no more than a thousand in all.
        assert_eq!((found.matches.len(), found.more), (MAX_MATCHES, true));
        assert_eq!(
            found.matches.iter().filter(|m| m.file == "0.txt").count(),
            100
        );

        let one = Query {
            files: Some(vec!["0.txt".into()]),
            ..text("x")
        };
        let found = search(dir.path(), &one).unwrap();
        assert_eq!((found.matches.len(), found.more), (MAX_PER_FILE, true));
    }
}
