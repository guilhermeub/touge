import type { SlashCommand } from "./backend";

/** The part of a message that the list under the caret completes. */
export type Token = { kind: "command" | "file"; query: string; start: number; end: number };

/**
 * What is being written at `caret`. A command is the message's first word, when it starts with a slash:
 * agents read one only there. A file is any word that starts with an at sign.
 */
export function tokenAt(text: string, caret: number): Token | null {
  const before = text.slice(0, caret);
  const command = /^\/(\S*)$/.exec(before);
  if (command) {
    const rest = /^\S*/.exec(text.slice(caret))![0];
    return { kind: "command", query: command[1], start: 0, end: caret + rest.length };
  }
  const file = /(?:^|\s)@(\S*)$/.exec(before);
  if (file) {
    const rest = /^\S*/.exec(text.slice(caret))![0];
    return { kind: "file", query: file[1], start: caret - file[1].length - 1, end: caret + rest.length };
  }
  return null;
}

const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/**
 * The files that `query` may mean, best first: the ones whose name starts with it, then the ones with it
 * elsewhere in the name, then the ones with it in a folder's name.
 */
export function matchFiles(files: string[], query: string, limit = 20): string[] {
  const wanted = query.toLowerCase();
  const ranks: string[][] = [[], [], []];
  for (const file of files) {
    const path = file.toLowerCase();
    const name = nameOf(path);
    const rank = name.startsWith(wanted) ? 0 : name.includes(wanted) ? 1 : path.includes(wanted) ? 2 : -1;
    if (rank >= 0 && ranks[rank].length < limit) ranks[rank].push(file);
  }
  return ranks.flat().slice(0, limit);
}

/** What may come right after a file's path in a sentence. */
const AFTER = /^$|^[\s,;:!?)\]}'"]|^\.(\s|$)/;

/**
 * The files of `files` that `text` names with an at sign, in order and once each. A path may have spaces,
 * so each at sign is read against the files that there are, and the longest path wins.
 */
export function mentioned(text: string, files: string[]): string[] {
  const found: string[] = [];
  for (let at = text.indexOf("@"); at >= 0; at = text.indexOf("@", at + 1)) {
    if (at > 0 && !/\s/.test(text[at - 1])) continue;
    const rest = text.slice(at + 1);
    let best = "";
    for (const file of files) {
      if (file.length > best.length && rest.startsWith(file) && AFTER.test(rest.slice(file.length))) best = file;
    }
    if (best && !found.includes(best)) found.push(best);
  }
  return found;
}

/** The commands whose name starts with `query`, then the ones that have it elsewhere in the name. */
export function matchCommands(commands: SlashCommand[], query: string): SlashCommand[] {
  const wanted = query.toLowerCase();
  const names = commands.map((command) => command.name.toLowerCase());
  const first = commands.filter((_, i) => names[i].startsWith(wanted));
  const rest = commands.filter((_, i) => !names[i].startsWith(wanted) && names[i].includes(wanted));
  return [...first, ...rest];
}

/** `text` with the token replaced by `word` and a space, and where the caret goes. */
export function complete(text: string, token: Token, word: string): { text: string; caret: number } {
  const after = text.slice(token.end).replace(/^ /, "");
  const start = `${text.slice(0, token.start)}${word} `;
  return { text: start + after, caret: start.length };
}
