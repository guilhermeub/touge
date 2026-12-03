const en = {
  tagline: "Review what your coding agents wrote.",
  openRepository: "Open repository",
  notARepository: "That folder is not a git repository. Choose another one.",
  git: "Git could not open that folder.",
  unexpected: "Something went wrong.",
};

const ptBR: typeof en = {
  tagline: "Revise o que seus agentes de código escreveram.",
  openRepository: "Abrir repositório",
  notARepository: "Essa pasta não é um repositório git. Escolha outra.",
  git: "O git não conseguiu abrir essa pasta.",
  unexpected: "Algo deu errado.",
};

const portuguese = navigator.language.toLowerCase().startsWith("pt");

document.documentElement.lang = portuguese ? "pt-BR" : "en";

/** UI strings in the system language. Agent output is never translated. */
export const t = portuguese ? ptBR : en;
