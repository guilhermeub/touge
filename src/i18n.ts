const en = {
  tagline: "Review what your coding agents wrote.",
  openRepository: "Open repository",
  notARepository: "That folder is not a git repository. Choose another one.",
  git: "Git could not open that folder.",
  config: "The agent configuration could not be read.",
  agent: "The agent stopped.",
  loginRequired:
    "The agent needs you to log in. For Claude Code, run this in a terminal and try again:\nnpx -y @agentclientprotocol/claude-agent-acp --cli auth login --claudeai",
  unexpected: "Something went wrong.",
  starting: "Starting agent…",
  connected: "Connected",
  retry: "Try again",
  working: "Working…",
  prompt: "Message to the agent",
  send: "Send",
  stop: "Stop",
  cancelled: "You stopped this reply.",
  endedEarly: "The agent ended this reply early.",
};

const ptBR: typeof en = {
  tagline: "Revise o que seus agentes de código escreveram.",
  openRepository: "Abrir repositório",
  notARepository: "Essa pasta não é um repositório git. Escolha outra.",
  git: "O git não conseguiu abrir essa pasta.",
  config: "Não foi possível ler a configuração do agente.",
  agent: "O agente parou.",
  loginRequired:
    "O agente precisa que você faça login. Para o Claude Code, rode isto em um terminal e tente de novo:\nnpx -y @agentclientprotocol/claude-agent-acp --cli auth login --claudeai",
  unexpected: "Algo deu errado.",
  starting: "Iniciando o agente…",
  connected: "Conectado",
  retry: "Tentar de novo",
  working: "Trabalhando…",
  prompt: "Mensagem para o agente",
  send: "Enviar",
  stop: "Parar",
  cancelled: "Você interrompeu esta resposta.",
  endedEarly: "O agente encerrou esta resposta antes do fim.",
};

const portuguese = navigator.language.toLowerCase().startsWith("pt");

document.documentElement.lang = portuguese ? "pt-BR" : "en";

/** UI strings in the system language. Agent output is never translated. */
export const t = portuguese ? ptBR : en;
