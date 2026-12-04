import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Hunk, Line } from "../backend";

/** Larger hunks, such as lock files, are cut until the user asks for the rest. */
const MAX_LINES = 400;

function kind(line: Line) {
  if (line.old === null) return { name: "added", sign: "+" };
  if (line.new === null) return { name: "removed", sign: "−" };
  return { name: "", sign: " " };
}

export default function Diff({ hunk }: { hunk: Hunk }) {
  const { t } = useTranslation();
  const [all, showAll] = useState(false);
  const lines = all ? hunk.lines : hunk.lines.slice(0, MAX_LINES);

  return (
    <div className="diff">
      <div className="file">
        {hunk.from && `${hunk.from} → `}
        {hunk.file}
      </div>
      {lines.length === 0 && <p className="muted">{t("review.noLines")}</p>}
      <div className="lines">
        {lines.map((line, i) => {
          const { name, sign } = kind(line);
          return (
            <div key={i} className={`line ${name}`}>
              <span className="number">{line.new ?? line.old}</span>
              <span className="sign">{sign}</span>
              <span>{line.text}</span>
            </div>
          );
        })}
      </div>
      {lines.length < hunk.lines.length && (
        <button type="button" onClick={() => showAll(true)}>
          {t("review.showAll", { count: hunk.lines.length })}
        </button>
      )}
    </div>
  );
}
