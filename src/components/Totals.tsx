import type { Hunk } from "../backend";
import { count } from "../review";

/** How many lines were added and removed. */
export default function Totals({ hunks }: { hunks: Hunk[] }) {
  const { added, removed } = count(hunks);
  return (
    <span className="totals">
      <span className="added">+{added}</span> <span className="removed">−{removed}</span>
    </span>
  );
}
