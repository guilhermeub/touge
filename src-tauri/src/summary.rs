//! What the agent says about its own changes. ACP has no such thing, so Touge
//! asks for it in a prompt of its own. See ADR 0004.

use serde::{Deserialize, Serialize};

use crate::review::{Comment, Hunk};

/// The rest is left out of the prompt to keep it short.
const MAX_HUNKS: usize = 200;
const MAX_LINES: usize = 4;
const MAX_CHARS: usize = 100;

const REQUEST: &str = r#"Describe the changes you made in this task to the person who will review them.
Do not use any tools and do not change anything. Write in the language of my messages.
Group the numbered parts of the diff below by what you were trying to do.
Reply with only a JSON object like this one:
{"changes": [{"title": "what the change does", "why": "the reason, in one or two sentences", "risk": "low, medium or high", "parts": [1, 2]}], "tests": [{"command": "a test command that you ran, exactly as you ran it", "passed": true}], "notCovered": ["what you did not test or handle"]}

"#;

const COMMENTS: &str = r#"I sent you the numbered review comments below. For each one, say in one or two sentences what you did about it, or why you did nothing.
Do not use any tools and do not change anything. Write in the language of my messages.
"#;
const WITH_SUMMARY: &str = r#"Put your answers in the same JSON object, as "comments": [{"number": 1, "reply": "what you did about it"}]

"#;
const ALONE: &str = r#"Reply with only a JSON object like this one:
{"comments": [{"number": 1, "reply": "what you did about it"}]}

"#;

/// What the agent says that it did about the comments it was sent.
#[derive(Deserialize)]
struct Answers {
    #[serde(default)]
    comments: Vec<Answer>,
}

#[derive(Deserialize)]
struct Answer {
    number: usize,
    reply: String,
}

/// `P` is how the changes refer to hunks.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Summary<P = String> {
    changes: Vec<Intent<P>>,
    #[serde(default)]
    tests: Vec<Test>,
    #[serde(default = "Vec::new")]
    not_covered: Vec<String>,
}

/// Hunks with the same purpose.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct Intent<P> {
    title: String,
    why: String,
    risk: Risk,
    parts: Vec<P>,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Risk {
    Low,
    High,
    #[serde(other)]
    Medium,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct Test {
    command: String,
    passed: bool,
}

/// Asks the agent to describe `hunks`, if there are any, and to say what it
/// did about `comments`, if there are any.
pub fn request(hunks: &[Hunk], comments: &[Comment]) -> String {
    let mut request = String::new();
    if !hunks.is_empty() {
        request.push_str(REQUEST);
        request.push_str(&parts(hunks));
    }
    if comments.is_empty() {
        return request;
    }
    if !hunks.is_empty() {
        request.push('\n');
    }
    request.push_str(COMMENTS);
    request.push_str(match hunks.is_empty() {
        true => ALONE,
        false => WITH_SUMMARY,
    });
    for (i, comment) in comments.iter().enumerate() {
        let Comment {
            file,
            line,
            code,
            text,
            ..
        } = comment;
        // Line 0 is a comment on the whole file.
        request.push_str(&match line {
            0 => format!("{}. {file}\n{text}\n", i + 1),
            _ => format!("{}. {file}:{line}\n> {}\n{text}\n", i + 1, code.trim()),
        });
        // The agent's own replies are in its conversation already.
        for reply in comment.replies.iter().filter(|reply| !reply.agent) {
            request.push_str(&format!("{}\n", reply.text));
        }
    }
    request
}

/// Reads what the agent did about each of `comments` from its reply to
/// [`request`]: the comment's id and the answer. Leaves out what is of no use.
pub fn parse_replies(reply: &str, comments: &[Comment]) -> Vec<(i64, String)> {
    let json = reply.find('{').zip(reply.rfind('}'));
    let answers = json
        .and_then(|(start, end)| reply.get(start..=end))
        .and_then(|json| serde_json::from_str::<Answers>(json).ok());
    let mut replies: Vec<(i64, String)> = Vec::new();
    for answer in answers.map(|answers| answers.comments).unwrap_or_default() {
        let comment = answer.number.checked_sub(1).and_then(|i| comments.get(i));
        let text = answer.reply.trim();
        if let Some(comment) = comment
            && !text.is_empty()
            && replies.iter().all(|(id, _)| *id != comment.id)
        {
            replies.push((comment.id, text.to_owned()));
        }
    }
    replies
}

/// The numbered hunks, as the request shows them.
fn parts(hunks: &[Hunk]) -> String {
    let mut request = String::new();
    for (i, hunk) in hunks.iter().take(MAX_HUNKS).enumerate() {
        request.push_str(&format!("{}. {}\n", i + 1, hunk.file));
        let changed = hunk.lines.iter().filter_map(|line| {
            let sign = match (line.old, line.new) {
                (None, _) => '+',
                (_, None) => '-',
                _ => return None,
            };
            let text: String = line.text.chars().take(MAX_CHARS).collect();
            Some(format!("{sign}{text}\n"))
        });
        request.extend(changed.take(MAX_LINES));
    }
    request
}

/// Reads the agent's reply to [`request`]. `None` if it is of no use.
pub fn parse(reply: &str, hunks: &[Hunk]) -> Option<Summary> {
    // Some agents add text or a code fence around the object.
    let json = reply.get(reply.find('{')?..=reply.rfind('}')?)?;
    let summary: Summary<usize> = serde_json::from_str(json).ok()?;
    // Each hunk belongs to one change only.
    let mut free: Vec<_> = hunks.iter().map(|hunk| Some(hunk.id.clone())).collect();
    let changes: Vec<_> = summary
        .changes
        .into_iter()
        .map(|change| Intent {
            title: change.title,
            why: change.why,
            risk: change.risk,
            parts: change
                .parts
                .into_iter()
                .filter_map(|number| free.get_mut(number.checked_sub(1)?)?.take())
                .collect(),
        })
        .filter(|change| !change.parts.is_empty())
        .collect();
    (!changes.is_empty()).then_some(Summary {
        changes,
        tests: summary.tests,
        not_covered: summary.not_covered,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_what_the_agent_did_about_each_comment() {
        let comment = |id: i64, text: &str| Comment {
            id,
            file: "a.rs".into(),
            line: 7,
            removed: false,
            code: "  let x = 1;".into(),
            text: text.into(),
            sent: true,
            resolved: false,
            replies: Vec::new(),
        };
        let mut comments = vec![comment(10, "Rename it"), comment(20, "Why?")];
        comments[1].replies = [(true, "Because."), (false, "Then add a test")]
            .map(|(agent, text)| crate::review::Reply {
                id: 0,
                agent,
                text: text.into(),
                sent: true,
            })
            .into();

        let alone = request(&[], &comments);
        assert!(alone.starts_with(COMMENTS) && alone.contains(ALONE));
        assert!(alone.ends_with(
            "1. a.rs:7\n> let x = 1;\nRename it\n2. a.rs:7\n> let x = 1;\nWhy?\nThen add a test\n"
        ));
        assert!(!alone.contains("Because."));
        let mut whole = comment(30, "Split this file");
        (whole.line, whole.code) = (0, String::new());
        assert!(request(&[], &[whole]).ends_with("1. a.rs\nSplit this file\n"));
        let hunk = Hunk {
            id: "a".into(),
            file: "x".into(),
            from: None,
            step: None,
            lines: Vec::new(),
        };
        let hunks = std::slice::from_ref(&hunk);
        assert_eq!(request(hunks, &[]), format!("{REQUEST}1. x\n"));
        let both = request(hunks, &comments);
        assert!(both.starts_with(REQUEST) && both.contains(WITH_SUMMARY));

        let reply = r#"```json
            {"changes": [{"title": "1", "why": "", "risk": "low", "parts": [1]}],
             "comments": [{"number": 2, "reply": " Added one. "}, {"number": 2, "reply": "again"},
                          {"number": 0, "reply": "x"}, {"number": 9, "reply": "x"}, {"number": 1, "reply": " "}]}```"#;
        assert_eq!(
            parse_replies(reply, &comments),
            [(20, "Added one.".to_owned())]
        );
        assert!(parse(reply, hunks).is_some());
        for useless in ["", "}{", "no", r#"{"comments": 3}"#, r#"{"changes": []}"#] {
            assert!(parse_replies(useless, &comments).is_empty());
        }
    }

    #[test]
    fn links_the_summary_to_hunks_and_ignores_wrong_numbers() {
        let hunks: Vec<_> = ["a", "b"]
            .map(|id| Hunk {
                id: id.into(),
                file: "x".into(),
                from: None,
                step: None,
                lines: Vec::new(),
            })
            .into();
        let reply = r#"Sure! ```json
            {"changes": [
                {"title": "1", "why": "", "risk": "high", "parts": [2, 0, 9]},
                {"title": "2", "why": "", "risk": "unclear", "parts": [1, 2]},
                {"title": "3", "why": "", "risk": "low", "parts": [2]}
            ]}```"#;

        let summary = parse(reply, &hunks).unwrap();

        let changes: Vec<_> = summary
            .changes
            .iter()
            .map(|change| (change.title.as_str(), change.risk, change.parts.join(" ")))
            .collect();
        assert_eq!(
            changes,
            [
                ("1", Risk::High, "b".into()),
                ("2", Risk::Medium, "a".into())
            ]
        );
        for useless in ["", "}{", "no", r#"{"changes": []}"#] {
            assert_eq!(parse(useless, &hunks), None);
        }
    }
}
