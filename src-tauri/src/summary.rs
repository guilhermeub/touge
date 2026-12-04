//! What the agent says about its own changes. ACP has no such thing, so Touge
//! asks for it in a prompt of its own. See ADR 0004.

use serde::{Deserialize, Serialize};

use crate::review::Hunk;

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

/// Asks the agent to describe `hunks`.
pub fn request(hunks: &[Hunk]) -> String {
    let mut request = REQUEST.to_owned();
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
