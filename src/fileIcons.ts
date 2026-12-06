/** What kind of thing a file is, which picks the color of its icon. */
export type Family = "code" | "data" | "text" | "other";

/** A drawing from the icon set, by the name this file gives it. */
export type Glyph = "braces" | "text" | "image" | "database" | "terminal" | "settings" | "lock" | "markup" | "file";

/** The icon of a file: a drawing, or a few letters for a language that has no drawing. */
export type FileIcon = { family: Family } & ({ glyph: Glyph; letters?: undefined } | { letters: string; glyph?: undefined });

const letters = (text: string): FileIcon => ({ family: "code", letters: text });
const glyph = (name: Glyph, family: Family): FileIcon => ({ family, glyph: name });

const PLAIN = glyph("file", "other");
const LOCK = glyph("lock", "other");
const SETTINGS = glyph("settings", "other");

/** Files that are known by their whole name. Lower case. */
const NAMES: Record<string, FileIcon> = {
  "package-lock.json": LOCK,
  "pnpm-lock.yaml": LOCK,
  "yarn.lock": LOCK,
  "cargo.lock": LOCK,
  dockerfile: SETTINGS,
  makefile: SETTINGS,
  ".gitignore": SETTINGS,
  ".gitattributes": SETTINGS,
  ".editorconfig": SETTINGS,
  ".npmrc": SETTINGS,
  license: glyph("text", "text"),
};

/** Files that are known by what follows the last dot of their name. Lower case. */
const EXTENSIONS: Record<string, FileIcon> = {
  ...same(["ts", "tsx", "mts", "cts"], letters("TS")),
  ...same(["js", "jsx", "mjs", "cjs"], letters("JS")),
  rs: letters("RS"),
  py: letters("PY"),
  go: letters("GO"),
  cs: letters("C#"),
  java: letters("JV"),
  kt: letters("KT"),
  swift: letters("SW"),
  rb: letters("RB"),
  php: letters("PH"),
  ...same(["c", "h"], letters("C")),
  ...same(["cpp", "cc", "cxx", "hpp"], letters("C+")),
  ...same(["sh", "bash", "zsh", "fish", "ps1", "bat", "cmd"], glyph("terminal", "code")),
  ...same(["html", "htm", "vue", "svelte", "xml", "svg"], glyph("markup", "text")),
  ...same(["css", "scss", "sass", "less"], { family: "text", letters: "#" }),
  ...same(["md", "mdx", "txt", "rst"], glyph("text", "text")),
  ...same(["json", "jsonc", "yaml", "yml", "toml", "ini", "env", "csv"], glyph("braces", "data")),
  ...same(["sql", "db", "sqlite"], glyph("database", "data")),
  ...same(["png", "jpg", "jpeg", "gif", "webp", "ico", "icns", "bmp"], glyph("image", "other")),
  lock: LOCK,
};

function same(keys: string[], icon: FileIcon) {
  return Object.fromEntries(keys.map((key) => [key, icon]));
}

/** The icon for the file at `path`. A file that Touge does not know gets the plain one. */
export function iconOf(path: string): FileIcon {
  const name = path.slice(path.lastIndexOf("/") + 1).toLowerCase();
  if (NAMES[name]) return NAMES[name];
  // `.env.local` is an env file, and `.env` has nothing after its only dot but its name.
  if (name === ".env" || name.startsWith(".env.")) return EXTENSIONS.env;
  const dot = name.lastIndexOf(".");
  return (dot > 0 && EXTENSIONS[name.slice(dot + 1)]) || PLAIN;
}
