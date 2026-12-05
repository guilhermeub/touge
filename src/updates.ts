/** A published version of Touge that is newer than the one that runs. */
export interface Update {
  version: string;
  /** What its release says, as its author wrote it. */
  notes: string;
  /** The page with its files. */
  address: string;
}

/** A release, as GitHub's API lists it. Only what Touge reads. */
export interface Release {
  tag_name: string;
  body?: string | null;
  html_url: string;
  draft: boolean;
}

/** Where GitHub lists Touge's releases. The request carries nothing about the user or the app. */
export const RELEASES = "https://api.github.com/repos/guilhermeub/touge/releases?per_page=20";

/** Touge asks at most once in this long when it starts. */
export const DAY = 24 * 60 * 60 * 1000;

/** The numbers of a version such as `v0.3.0`, or nothing for a tag that is not one. */
export function numbers(version: string): number[] | undefined {
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(version.trim());
  return match?.slice(1).map(Number);
}

/** Whether version `a` comes after version `b`. */
export function after(a: number[], b: number[]) {
  const at = a.findIndex((part, i) => part !== b[i]);
  return at !== -1 && a[at] > b[at];
}

/**
 * The newest release that comes after `current`, if there is one.
 * GitHub does not say in what order it lists releases, so every one is compared.
 */
export function newest(releases: Release[], current: string): Update | undefined {
  let best = numbers(current);
  if (!best) return undefined;
  let found: Update | undefined;
  for (const { tag_name, body, html_url, draft } of releases) {
    const version = numbers(tag_name);
    if (draft || !version || !after(version, best)) continue;
    best = version;
    found = { version: version.join("."), notes: body?.trim() ?? "", address: html_url };
  }
  return found;
}

/** Asks GitHub for a version newer than `current`. Fails when GitHub cannot be reached or refuses. */
export async function findUpdate(current: string): Promise<Update | undefined> {
  // Only a header that needs no question before the request: one request, not two.
  const response = await fetch(RELEASES, { headers: { Accept: "application/vnd.github+json" }, credentials: "omit", referrerPolicy: "no-referrer" });
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
  const releases: unknown = await response.json();
  return newest(Array.isArray(releases) ? (releases as Release[]) : [], current);
}
