//! What a repository's own checker says about a task's files: its type checker
//! or linter, run as a command. Touge reads the places out of what the command
//! prints, in the formats that most checkers share. See ADR 0020.

use std::path::Path;

use serde::{Deserialize, Serialize};

/// More than this is a checker gone wrong, and nobody reads that many.
const MAX_PROBLEMS: usize = 500;

/// Something that a checker found at a line of a file.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Problem {
    /// Inside the task's folder.
    pub file: String,
    pub line: u32,
    pub column: Option<u32>,
    pub severity: Severity,
    pub message: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Severity {
    /// Also what a checker does not call anything.
    Error,
    Warning,
}

/// The problems in what a checker printed when it ran inside `dir`. A place
/// counts only if it names a file of `dir`, so that other text with colons and
/// numbers is not taken for one. What is in no known format is left out: the
/// user still has the output.
pub fn parse(output: &str, dir: &Path) -> Vec<Problem> {
    let mut problems: Vec<Problem> = Vec::new();
    // What rustc says before the line with the place, and the file that
    // ESLint names before its problems.
    let mut said: Option<&str> = None;
    let mut named: Option<String> = None;
    for line in output.lines() {
        let text = line.trim();
        let found = if let Some(place) = text.strip_prefix("--> ") {
            let message = said.take().unwrap_or_default();
            at_colons(place, dir).map(|(file, line, column, _)| (file, line, column, message))
        } else {
            at_colons(text, dir)
                .or_else(|| at_parentheses(text, dir))
                .or_else(|| under(named.as_deref(), text))
        };
        match found {
            Some((file, line, column, message)) => {
                let (severity, message) = severity(message);
                let problem = Problem {
                    file,
                    line,
                    column,
                    severity,
                    message: message.to_owned(),
                };
                if !problems.contains(&problem) {
                    problems.push(problem);
                }
                if problems.len() == MAX_PROBLEMS {
                    break;
                }
            }
            None if text.starts_with("error") || text.starts_with("warning") => said = Some(text),
            None => {
                if let Some(file) = inside(text, dir) {
                    named = Some(file);
                }
            }
        }
    }
    problems
}

type Found<'a> = (String, u32, Option<u32>, &'a str);

/// `file` as the diff has it, if it is a file of `dir`.
fn inside(file: &str, dir: &Path) -> Option<String> {
    let file = file.trim().trim_start_matches("./");
    if file.is_empty() {
        return None;
    }
    let path = Path::new(file);
    let relative = match path.is_absolute() {
        true => path.strip_prefix(dir).ok()?,
        false => path,
    };
    let is_file = dir.join(relative).is_file();
    is_file.then(|| relative.to_string_lossy().replace('\\', "/"))
}

/// The digits that `text` starts with, and the rest.
fn number(text: &str) -> Option<(u32, &str)> {
    let end = text
        .find(|c: char| !c.is_ascii_digit())
        .unwrap_or(text.len());
    let number = text[..end].parse().ok()?;
    Some((number, &text[end..]))
}

/// `file:line:column: message` and `file:line: message`, as compilers and most
/// linters print.
fn at_colons<'a>(text: &'a str, dir: &Path) -> Option<Found<'a>> {
    text.match_indices(':').find_map(|(at, _)| {
        let (line, rest) = number(&text[at + 1..])?;
        let (column, rest) = match rest.strip_prefix(':').and_then(number) {
            Some((column, rest)) => (Some(column), rest),
            None => (None, rest),
        };
        if !rest.is_empty() && !rest.starts_with([':', ' ']) {
            return None;
        }
        let file = inside(&text[..at], dir)?;
        Some((file, line, column, rest.trim_start_matches(':').trim()))
    })
}

/// `file(line,column): message`, as the TypeScript compiler prints.
fn at_parentheses<'a>(text: &'a str, dir: &Path) -> Option<Found<'a>> {
    text.match_indices('(').find_map(|(at, _)| {
        let (line, rest) = number(&text[at + 1..])?;
        let (column, rest) = match rest.strip_prefix(',').and_then(number) {
            Some((column, rest)) => (Some(column), rest),
            None => (None, rest),
        };
        let rest = rest.strip_prefix(')')?;
        let file = inside(&text[..at], dir)?;
        Some((file, line, column, rest.trim_start_matches(':').trim()))
    })
}

/// `line:column  error  message` under a line with only the file, as ESLint
/// prints.
fn under<'a>(file: Option<&str>, text: &'a str) -> Option<Found<'a>> {
    let (line, rest) = number(text)?;
    let (column, rest) = number(rest.strip_prefix(':')?)?;
    let message = rest.strip_prefix(' ')?.trim();
    let known = message.starts_with("error") || message.starts_with("warning");
    known
        .then(|| (file.map(str::to_owned), line, Some(column), message))
        .and_then(|(file, line, column, message)| Some((file?, line, column, message)))
}

/// Takes the word that says how bad it is off the start of a message.
fn severity(message: &str) -> (Severity, &str) {
    for (word, severity) in [("error", Severity::Error), ("warning", Severity::Warning)] {
        let named = message
            .get(..word.len())
            .is_some_and(|start| start.eq_ignore_ascii_case(word));
        if named {
            let rest = &message[word.len()..];
            // `error[E0308]: mismatched types` keeps its code.
            let rest = match rest.strip_prefix('[') {
                Some(_) => rest,
                None => rest.trim_start_matches(':').trim_start(),
            };
            return (severity, rest);
        }
    }
    (Severity::Error, message)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_places_that_checkers_print() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir(dir.path().join("src")).unwrap();
        for file in ["src/a.ts", "src/b.rs", "c.py", "d.js"] {
            std::fs::write(dir.path().join(file), "").unwrap();
        }
        let root = dir.path().to_string_lossy();
        let output = format!(
            "> tsc --noEmit
src/a.ts(12,5): error TS2322: Type 'string' is not assignable to type 'number'.
src/gone.ts(1,1): error TS1: Not a file of the task.
c.py:3:1: E501 Line too long
./c.py:9: warning: unused import
{root}/src/b.rs:7:13: error[E0308]: mismatched types
warning: unused variable: `x`
  --> src/b.rs:2:9
   |
{root}/d.js
  4:10  warning  'y' is defined but never used  no-unused-vars
  5:1   error    Unexpected console statement    no-console
Finished at 12:30: 2 problems
c.py:3:1: E501 Line too long
"
        );

        let found: Vec<_> = parse(&output, dir.path())
            .into_iter()
            .map(|p| (p.file, p.line, p.column, p.severity, p.message))
            .collect();
        let (error, warning) = (Severity::Error, Severity::Warning);
        let expected = [
            (
                "src/a.ts",
                12,
                Some(5),
                error,
                "TS2322: Type 'string' is not assignable to type 'number'.",
            ),
            ("c.py", 3, Some(1), error, "E501 Line too long"),
            ("c.py", 9, None, warning, "unused import"),
            ("src/b.rs", 7, Some(13), error, "[E0308]: mismatched types"),
            ("src/b.rs", 2, Some(9), warning, "unused variable: `x`"),
            (
                "d.js",
                4,
                Some(10),
                warning,
                "'y' is defined but never used  no-unused-vars",
            ),
            (
                "d.js",
                5,
                Some(1),
                error,
                "Unexpected console statement    no-console",
            ),
        ];
        let expected: Vec<_> = expected
            .into_iter()
            .map(|(file, line, column, severity, message)| {
                (file.to_owned(), line, column, severity, message.to_owned())
            })
            .collect();
        assert_eq!(found, expected);
    }
}
