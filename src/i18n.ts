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
  stopped: "You stopped this reply.",
  endedEarly: "The agent ended this reply early.",
  needsYou: "Needs you",
  toolCall: "Tool call",
  details: "Details",
  pending: "Pending",
  in_progress: "Running",
  completed: "Done",
  failed: "Failed",
  cancelled: "Cancelled",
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
  stopped: "Você interrompeu esta resposta.",
  endedEarly: "O agente encerrou esta resposta antes do fim.",
  needsYou: "Precisa de você",
  toolCall: "Chamada de ferramenta",
  details: "Detalhes",
  pending: "Pendente",
  in_progress: "Executando",
  completed: "Concluída",
  failed: "Falhou",
  cancelled: "Cancelada",
};

const portuguese = navigator.language.toLowerCase().startsWith("pt");

document.documentElement.lang = portuguese ? "pt-BR" : "en";

/** UI strings in the system language. Agent output is never translated. */
export const t = portuguese ? ptBR : en;
