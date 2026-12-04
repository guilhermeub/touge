import { css } from "@codemirror/lang-css";
import { go } from "@codemirror/lang-go";
import { html } from "@codemirror/lang-html";
import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { markdown } from "@codemirror/lang-markdown";
import { python } from "@codemirror/lang-python";
import { rust } from "@codemirror/lang-rust";
import { sql } from "@codemirror/lang-sql";
import { yaml } from "@codemirror/lang-yaml";
import type { LanguageSupport } from "@codemirror/language";
import { highlightTree, tagHighlighter, tags } from "@lezer/highlight";

interface Language {
  /** The language's own name, which is not translated. */
  name: string;
  extensions: string[];
  support: () => LanguageSupport;
}

const languages: Language[] = [
  { name: "TypeScript", extensions: ["ts", "mts", "cts"], support: () => javascript({ typescript: true }) },
  { name: "TypeScript JSX", extensions: ["tsx"], support: () => javascript({ typescript: true, jsx: true }) },
  { name: "JavaScript", extensions: ["js", "mjs", "cjs", "jsx"], support: () => javascript({ jsx: true }) },
  { name: "Rust", extensions: ["rs"], support: rust },
  { name: "JSON", extensions: ["json"], support: json },
  { name: "CSS", extensions: ["css"], support: css },
  { name: "HTML", extensions: ["html", "htm"], support: html },
  { name: "Markdown", extensions: ["md", "markdown"], support: markdown },
  { name: "Python", extensions: ["py"], support: python },
  { name: "Go", extensions: ["go"], support: go },
  { name: "SQL", extensions: ["sql"], support: sql },
  { name: "YAML", extensions: ["yaml", "yml"], support: yaml },
];

const loaded = new Map<Language, LanguageSupport>();

/** The language of a file, by its extension. Files of other languages are plain text. */
export function languageOf(file: string) {
  const extension = file.slice(file.lastIndexOf(".") + 1).toLowerCase();
  const language = languages.find(({ extensions }) => extensions.includes(extension));
  if (!language) return undefined;
  if (!loaded.has(language)) loaded.set(language, language.support());
  return { name: language.name, support: loaded.get(language)! };
}

/** The four kinds of code that get a color, as in docs/design. */
export const kinds = [
  {
    name: "keyword",
    tags: [tags.keyword, tags.modifier, tags.operatorKeyword, tags.self, tags.standard(tags.typeName)],
  },
  {
    name: "function",
    tags: [tags.function(tags.variableName), tags.function(tags.propertyName), tags.className, tags.macroName],
  },
  {
    name: "literal",
    tags: [tags.string, tags.special(tags.string), tags.number, tags.bool, tags.null, tags.regexp, tags.atom],
  },
  { name: "comment", tags: [tags.comment] },
];

const highlighter = tagHighlighter(kinds.map(({ name, tags }) => ({ tag: tags, class: `tok-${name}` })));

/** A piece of a line, and its kind if it has a color. */
export interface Token {
  text: string;
  kind?: string;
}

/**
 * Colors `lines` of `file`. The lines are read as one text, so when they start
 * inside a comment or a string of several lines, that part gets no color.
 */
export function highlight(file: string, lines: string[]): Token[][] {
  const plain = lines.map((text) => [{ text }]);
  const language = languageOf(file);
  if (!language || lines.length === 0) return plain;
  const text = lines.join("\n");
  let tree;
  try {
    tree = language.support.language.parser.parse(text);
  } catch {
    return plain;
  }
  const result: Token[][] = lines.map(() => []);
  let line = 0;
  let lineStart = 0;
  let at = 0;

  // Adds the text up to `to`, which may run over several lines.
  function add(to: number, kind?: string) {
    while (at < to) {
      const lineEnd = lineStart + lines[line].length;
      const end = Math.min(to, lineEnd);
      if (end > at) result[line].push({ text: text.slice(at, end), kind });
      at = end;
      if (at === lineEnd && at < to) {
        at += 1;
        lineStart = at;
        line += 1;
      }
    }
  }

  highlightTree(tree, highlighter, (from, to, kind) => {
    add(from);
    add(to, kind);
  });
  add(text.length);
  return result;
}
