use std::collections::BTreeMap;
use std::io::ErrorKind;
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::error::{Error, Result};

const FILE: &str = "config.json";

/// An agent from the ACP registry, started with npx. The versions are fixed, so
/// that Touge does not ask the network which agents exist. See ADR 0007.
struct BuiltIn {
    id: &'static str,
    name: &'static str,
    package: &'static str,
    args: &'static [&'static str],
    env: &'static [(&'static str, &'static str)],
}

const BUILT_IN: &[BuiltIn] = &[
    BuiltIn {
        id: "claude",
        name: "Claude",
        package: "@agentclientprotocol/claude-agent-acp@0.114.0",
        args: &[],
        env: &[],
    },
    BuiltIn {
        id: "codex",
        name: "Codex (ChatGPT)",
        package: "@agentclientprotocol/codex-acp@2.13.0",
        args: &[],
        env: &[],
    },
    BuiltIn {
        id: "gemini",
        name: "Gemini CLI",
        package: "@google/gemini-cli@0.72.0",
        args: &["--acp"],
        // Without a way to log in, Gemini CLI exits before it speaks ACP. This
        // one is the login with a Google account.
        env: &[("GOOGLE_GENAI_USE_GCA", "true")],
    },
];

/// The id of the agent in `config.json`.
const CUSTOM: &str = "custom";

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Config {
    agent: AgentConfig,
}

/// An agent that the user can pick for a task.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Kind {
    pub id: String,
    pub name: String,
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
    /// The agents to pick from. The one in `config.json`, in the app config
    /// folder, comes first when that file exists.
    pub fn kinds(config_dir: &Path) -> Result<Vec<Kind>> {
        let custom = Self::custom(config_dir)?.map(|agent| Kind {
            id: CUSTOM.into(),
            name: agent.command,
        });
        let built_in = BUILT_IN.iter().map(|agent| Kind {
            id: agent.id.into(),
            name: agent.name.into(),
        });
        Ok(custom.into_iter().chain(built_in).collect())
    }

    /// How to start the agent `kind`. Without one, it is the first to pick from.
    pub fn load(config_dir: &Path, kind: Option<&str>) -> Result<Self> {
        let custom = Self::custom(config_dir)?;
        let kind = kind.unwrap_or(match custom {
            Some(_) => CUSTOM,
            None => BUILT_IN[0].id,
        });
        if kind == CUSTOM {
            return custom
                .ok_or_else(|| Error::Config(config_dir.join(FILE).display().to_string()));
        }
        let agent = BUILT_IN
            .iter()
            .find(|agent| agent.id == kind)
            .ok_or_else(|| Error::Config(kind.to_owned()))?;
        // npx fails when its prefix does not exist.
        std::fs::create_dir_all(config_dir)
            .map_err(|e| Error::Config(format!("{}: {e}", config_dir.display())))?;
        Ok(agent.launch(config_dir))
    }

    fn custom(config_dir: &Path) -> Result<Option<Self>> {
        let path = config_dir.join(FILE);
        let text = match std::fs::read_to_string(&path) {
            Ok(text) => text,
            Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
            Err(e) => return Err(Error::Config(format!("{}: {e}", path.display()))),
        };
        serde_json::from_str::<Config>(&text)
            .map(|config| Some(config.agent))
            .map_err(|e| Error::Config(format!("{}: {e}", path.display())))
    }
}

impl BuiltIn {
    /// The agent runs inside the opened repository. `--prefix` stops npx from
    /// reading that repository's `.npmrc` and `node_modules`, which could
    /// otherwise replace the agent with other code.
    fn launch(&self, prefix: &Path) -> AgentConfig {
        let npx = ["--prefix", &prefix.to_string_lossy(), "-y", self.package].map(String::from);
        let args = self.args.iter().map(|&arg| arg.to_owned());
        let env = self
            .env
            .iter()
            .map(|&(name, value)| (name.into(), value.into()));
        AgentConfig {
            command: "npx".into(),
            args: npx.into_iter().chain(args).collect(),
            env: env.collect(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn offers_the_built_in_agents_and_the_one_in_the_file() {
        let dir = tempfile::tempdir().unwrap();
        let ids = |dir: &Path| {
            let kinds = AgentConfig::kinds(dir).unwrap();
            kinds.into_iter().map(|kind| kind.id).collect::<Vec<_>>()
        };
        assert_eq!(ids(dir.path()), ["claude", "codex", "gemini"]);
        assert_eq!(AgentConfig::load(dir.path(), None).unwrap().command, "npx");
        let gemini = AgentConfig::load(dir.path(), Some("gemini")).unwrap();
        assert_eq!(gemini.args.last().unwrap(), "--acp");
        assert!(gemini.env.contains_key("GOOGLE_GENAI_USE_GCA"));
        assert!(AgentConfig::load(dir.path(), Some("custom")).is_err());
        assert!(AgentConfig::load(dir.path(), Some("other")).is_err());

        let file = dir.path().join("config.json");
        std::fs::write(
            &file,
            r#"{"agent":{"command":"my-agent","args":["--acp"]}}"#,
        )
        .unwrap();
        assert_eq!(ids(dir.path()), ["custom", "claude", "codex", "gemini"]);
        let agent = AgentConfig::load(dir.path(), None).unwrap();
        assert_eq!((agent.command.as_str(), agent.args.len()), ("my-agent", 1));
        assert_eq!(
            AgentConfig::load(dir.path(), Some("codex"))
                .unwrap()
                .command,
            "npx"
        );

        std::fs::write(&file, "{").unwrap();
        assert!(matches!(
            AgentConfig::load(dir.path(), None),
            Err(Error::Config(_))
        ));
    }
}
