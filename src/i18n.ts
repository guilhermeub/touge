const en = {
  tagline: "Review what your coding agents wrote.",
  openRepository: "Open repository",
  notARepository: "That folder is not a git repository. Choose another one.",
  git: "Git could not open that folder.",
  config: "The agent configuration could not be read.",
  agent: "The agent stopped.",
  loginRequired: "The agent needs you to log in. Run this in a terminal, then try again:",
  unexpected: "Something went wrong.",
  starting: "Starting agent…",
  connected: "Connected",
  retry: "Try again",
};

const ptBR: typeof en = {
  tagline: "Revise o que seus agentes de código escreveram.",
  openRepository: "Abrir repositório",
  notARepository: "Essa pasta não é um repositório git. Escolha outra.",
  git: "O git não conseguiu abrir essa pasta.",
  config: "Não foi possível ler a configuração do agente.",
  agent: "O agente parou.",
  loginRequired: "O agente precisa que você faça login. Rode isto em um terminal e tente de novo:",
  unexpected: "Algo deu errado.",
  starting: "Iniciando o agente…",
  connected: "Conectado",
  retry: "Tentar de novo",
};

const portuguese = navigator.language.toLowerCase().startsWith("pt");

document.documentElement.lang = portuguese ? "pt-BR" : "en";

/** UI strings in the system language. Agent output is never translated. */
export const t = portuguese ? ptBR : en;
