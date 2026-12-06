import type { SlashCommand } from "./backend";

/** The part of a message that the list under the caret completes. */
export type Token = { kind: "command"; query: string; start: number; end: number };

/**
 * What is being written at `caret`. A command is the message's first word, when it starts with a slash:
 * agents read one only there.
 */
export function tokenAt(text: string, caret: number): Token | null {
  const before = text.slice(0, caret);
  const command = /^\/(\S*)$/.exec(before);
  if (command) {
    const rest = /^\S*/.exec(text.slice(caret))![0];
    return { kind: "command", query: command[1], start: 0, end: caret + rest.length };
  }
  return null;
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
