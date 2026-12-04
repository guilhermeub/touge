import { useEffect, useState } from "react";
import { type Found, type Match, searchFiles } from "./backend";

/** How the text is searched for. */
export interface Options {
  matchCase: boolean;
  wholeWord: boolean;
  regex: boolean;
  /** Searches only the files that the task changed. */
  changed: boolean;
}

/** Waits for the user to stop typing, in milliseconds. */
const DELAY = 200;

/**
 * Searches a task's files as the user types. `changed` are the files that the
 * task changed, and the search runs again when `version` does.
 */
export function useSearch(id: number, changed: string[], version: unknown) {
  const [text, setText] = useState("");
  const [options, setOptions] = useState<Options>({ matchCase: false, wholeWord: false, regex: false, changed: false });
  const [found, setFound] = useState<Found>();
  const [error, setError] = useState<unknown>();
  const { matchCase, wholeWord, regex } = options;
  // Text, so that the search runs again only when the files are others.
  const only = options.changed ? JSON.stringify(changed) : undefined;

  useEffect(() => {
    if (!text) {
      setFound(undefined);
      setError(undefined);
      return;
    }
    let current = true;
    const show = (found?: Found, error?: unknown) => {
      if (!current) return;
      setFound(found);
      setError(error);
    };
    const files = only === undefined ? undefined : (JSON.parse(only) as string[]);
    const timer = setTimeout(() => {
      searchFiles(id, { text, matchCase, wholeWord, regex, files }).then(show, (e) => show(undefined, e));
    }, DELAY);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [id, text, matchCase, wholeWord, regex, only, version]);

  return { text, setText, options, setOptions, found, error };
}

export type SearchState = ReturnType<typeof useSearch>;

/**
 * How many characters of a line match, from the match's column on. Zero when
 * this cannot tell: git's regular expressions are not quite JavaScript's.
 */
export function lengthOf(match: Match, text: string, { matchCase, wholeWord, regex }: Options) {
  const source = regex ? text : text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  try {
    const pattern = new RegExp(wholeWord ? `\\b(?:${source})\\b` : source, matchCase ? "y" : "iy");
    pattern.lastIndex = match.column - 1;
    return pattern.exec(match.text)?.[0].length ?? 0;
  } catch {
    return 0;
  }
}
