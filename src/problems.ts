import type { Hunk, Problem } from "./backend";

/**
 * Tells the problems on lines that the task added or changed from the ones that already existed or are
 * outside the change. The first ones are the task's to answer for.
 */
export function split(problems: Problem[], hunks: Hunk[]) {
  const added = new Set(
    hunks.flatMap((hunk) =>
      hunk.lines.filter((line) => line.old === null).map((line) => `${hunk.file}:${line.new}`),
    ),
  );
  const mine: Problem[] = [];
  const others: Problem[] = [];
  for (const problem of problems) (added.has(`${problem.file}:${problem.line}`) ? mine : others).push(problem);
  return { mine, others };
}

/** `file:line`, with the column if the checker gave one. */
export const whereOf = ({ file, line, column }: Problem) => [file, line, ...(column ? [column] : [])].join(":");
