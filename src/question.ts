import type { Answer, Field } from "./backend";

/** What the user has put in a question's fields so far: text as typed, also for a number. */
export type Draft = Record<string, string | boolean | string[]>;

/** What is wrong with a field's value, as a key of `question.problem` and what its text needs. */
export type Problem = { key: "required" | "tooShort" | "tooLong" | "email" | "uri" | "number" | "integer" | "tooSmall" | "tooLarge" | "tooFew" | "tooMany"; limit?: number };

/** The fields as the agent wants them to start. */
export function start(fields: Field[]): Draft {
  const draft: Draft = {};
  for (const field of fields) {
    if (field.kind === "toggle") draft[field.name] = field.default ?? false;
    else if (field.kind === "choices") draft[field.name] = field.default;
    else draft[field.name] = field.default === null ? "" : String(field.default);
  }
  return draft;
}

/** What is wrong with what the user put in `field`, if anything. */
export function problem(field: Field, value: Draft[string]): Problem | undefined {
  if (field.kind === "toggle") return undefined;
  if (field.kind === "choices") {
    const count = (value as string[]).length;
    if (count === 0 && !field.required && !field.min) return undefined;
    if (count === 0 && field.required) return { key: "required" };
    if (field.min !== null && count < field.min) return { key: "tooFew", limit: field.min };
    if (field.max !== null && count > field.max) return { key: "tooMany", limit: field.max };
    return undefined;
  }
  const text = (value as string).trim();
  // A field that is not required may stay empty, whatever its limits.
  if (text === "") return field.required ? { key: "required" } : undefined;
  if (field.kind === "choice") return undefined;
  if (field.kind === "number") {
    const number = Number(text);
    if (!Number.isFinite(number)) return { key: "number" };
    if (field.integer && !Number.isSafeInteger(number)) return { key: "integer" };
    if (field.min !== null && number < field.min) return { key: "tooSmall", limit: field.min };
    if (field.max !== null && number > field.max) return { key: "tooLarge", limit: field.max };
    return undefined;
  }
  // As the protocol counts: in characters, not in what the user sees as letters.
  const length = [...text].length;
  if (field.min !== null && length < field.min) return { key: "tooShort", limit: field.min };
  if (field.max !== null && length > field.max) return { key: "tooLong", limit: field.max };
  if (field.format === "email" && !/^[^@\s]+@[^@\s]+$/.test(text)) return { key: "email" };
  if (field.format === "uri" && !URL.canParse(text)) return { key: "uri" };
  return undefined;
}

/** The answer to send: each field's value in its own type. A field left empty is left out. */
export function answer(fields: Field[], draft: Draft): Record<string, Answer> {
  const values: Record<string, Answer> = {};
  for (const field of fields) {
    const value = draft[field.name];
    if (field.kind === "toggle") values[field.name] = value as boolean;
    else if (field.kind === "choices") {
      if ((value as string[]).length > 0) values[field.name] = value as string[];
    } else {
      const text = (value as string).trim();
      if (text === "") continue;
      if (field.kind === "number") values[field.name] = Number(text);
      // The field for a date and a time has no time zone, and the format asks for one.
      else if (field.kind === "text" && field.format === "dateTime") values[field.name] = new Date(text).toISOString();
      else values[field.name] = text;
    }
  }
  return values;
}

/** An answer's value as the user reads it: the title of an option, not its key. */
export function said(field: Field | undefined, value: Answer): string {
  const options = field && (field.kind === "choice" || field.kind === "choices") ? field.options : [];
  const title = (key: string) => options.find((option) => option.value === key)?.title ?? key;
  if (Array.isArray(value)) return value.map(title).join(", ");
  return typeof value === "string" ? title(value) : String(value);
}

/** A page's address in three parts, so that the place it leads to stands out from the rest. */
export type Page = {
  before: string;
  /** The host, and the port if the address has one. */
  host: string;
  after: string;
  /** Whether the host's name may look like another: it has letters that are not written as they are read. */
  odd: boolean;
};

/** Splits the address of a page that a question sends the user to. `undefined` if it is not an address. */
export function page(link: string): Page | undefined {
  if (!URL.canParse(link)) return undefined;
  const { protocol, host, hostname } = new URL(link);
  const before = `${protocol}//`;
  // Touge's own check wrote the address, so it starts with these two.
  if (!link.startsWith(before + host)) return undefined;
  const odd = hostname.split(".").some((label) => label.startsWith("xn--"));
  return { before, host, after: link.slice(before.length + host.length), odd };
}
