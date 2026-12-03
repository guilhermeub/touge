use std::collections::BTreeMap;
use std::io::ErrorKind;
use std::path::Path;

use serde::Deserialize;

use crate::error::{Error, Result};

const CLAUDE_ADAPTER: &str = "@agentclientprotocol/claude-agent-acp@0.114.0";

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Config {
    agent: AgentConfig,
}

/// The command that starts an ACP agent on stdio.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AgentConfig {
    pub command: String,
    #[serde(default)]
    pub args: Vec<String>,
    #[serde(default)]
    pub env: BTreeMap<String, String>,
}

impl AgentConfig {
    /// Reads `config.json` from the app config folder. Without that file, the
    /// agent is Claude Code.
    pub fn load(config_dir: &Path) -> Result<Self> {
        let path = config_dir.join("config.json");
        let text = match std::fs::read_to_string(&path) {
            Ok(text) => text,
            Err(e) if e.kind() == ErrorKind::NotFound => {
                // npx fails when its prefix does not exist.
                std::fs::create_dir_all(config_dir)
                    .map_err(|e| Error::Config(format!("{}: {e}", config_dir.display())))?;
                return Ok(Self::claude(config_dir));
            }
            Err(e) => return Err(Error::Config(format!("{}: {e}", path.display()))),
        };
        serde_json::from_str::<Config>(&text)
            .map(|config| config.agent)
            .map_err(|e| Error::Config(format!("{}: {e}", path.display())))
    }

    /// The agent runs inside the opened repository. `--prefix` stops npx from
    /// reading that repository's `.npmrc` and `node_modules`, which could
    /// otherwise replace the adapter with other code.
    fn claude(prefix: &Path) -> Self {
        Self {
            command: "npx".into(),
            args: vec![
                "--prefix".into(),
                prefix.to_string_lossy().into_owned(),
                "-y".into(),
                CLAUDE_ADAPTER.into(),
            ],
            env: BTreeMap::new(),
        }
    }

    /// A command the user can run to log in, for the agents we know.
    pub fn login_command(&self) -> Option<String> {
        self.args
            .iter()
            .any(|arg| arg == CLAUDE_ADAPTER)
            .then(|| format!("npx -y {CLAUDE_ADAPTER} --cli auth login --claudeai"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn defaults_to_claude_and_reads_overrides() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(AgentConfig::load(dir.path()).unwrap().command, "npx");

        let file = dir.path().join("config.json");
        std::fs::write(&file, r#"{"agent":{"command":"gemini","args":["--acp"]}}"#).unwrap();
        let agent = AgentConfig::load(dir.path()).unwrap();
        assert_eq!((agent.command.as_str(), agent.args.len()), ("gemini", 1));

        std::fs::write(&file, "{").unwrap();
        assert!(matches!(
            AgentConfig::load(dir.path()),
            Err(Error::Config(_))
        ));
    }
}
