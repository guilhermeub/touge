/** The hosts of this computer. A preview shows nothing from anywhere else. */
const LOCAL = ["localhost", "127.0.0.1", "[::1]"];

/**
 * The address as the preview loads it, or `undefined` when it is not a page of
 * this computer. `0.0.0.0` is where a server listens, not where a page is.
 */
export function local(address: string): string | undefined {
  let url: URL;
  try {
    url = new URL(address.includes("://") ? address : `http://${address}`);
  } catch {
    return undefined;
  }
  if (url.hostname === "0.0.0.0") url.hostname = "localhost";
  const web = url.protocol === "http:" || url.protocol === "https:";
  // A name and a password in an address are a way to make it look like another.
  if (!web || !LOCAL.includes(url.hostname) || url.username || url.password) return undefined;
  return url.href;
}

/** The first address of this computer that a run command printed, such as the one a dev server announces. */
export function findAddress(output: string): string | undefined {
  const printed = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?::\d+)?(?:\/[^\s"'<>)\]]*)?/g;
  for (const [found] of output.matchAll(printed)) {
    // A sentence may end right after the address.
    const address = local(found.replace(/[.,;:]+$/, ""));
    if (address) return address;
  }
  return undefined;
}

/** Where a task's app is: the repository's own address if it has one, or the one that the run printed. */
export const addressOf = (output: string, fixed: string) => local(fixed.trim()) ?? findAddress(output);
