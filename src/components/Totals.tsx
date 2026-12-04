import type { Hunk } from "../backend";
import { count } from "../review";

/** How many lines were added and removed. */
export default function Totals({ hunks }: { hunks: Hunk[] }) {
  const { added, removed } = count(hunks);
  return (
    <span className="totals">
      {added > 0 && <span className="added">+{added}</span>}
      {added > 0 && removed > 0 && " "}
      {removed > 0 && <span className="removed">−{removed}</span>}
    </span>
  );
}
