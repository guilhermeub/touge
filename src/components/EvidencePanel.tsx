import { Check, ChevronRight, Dot } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Item, ToolItem } from "../conversation";
import Splitter, { usePanel } from "./Splitter";
import { type Change, describe, findCommand, lastSummary, output, planOf, toolItems } from "../review";

/** A tool call that can be opened to see what it returned. */
function Step({ item }: { item: ToolItem }) {
  const { t } = useTranslation();
  const { tool } = item;
  return (
    <details className="step">
      <summary>
        {describe(item) ?? t("tool.untitled")}
        {tool.status === "failed" && <b> {t("tool.status.failed")}</b>}
      </summary>
      <pre>{[tool.title, output(item)].filter(Boolean).join("\n\n")}</pre>
    </details>
  );
}

interface Props {
  items: Item[];
  change: Change;
}

/** What supports a change: the agent's plan, its steps and its tests. */
export default function EvidencePanel({ items, change }: Props) {
  const { t } = useTranslation();
  const plan = planOf(items, change);
  const steps = toolItems(items);
  const own = steps.filter(({ tool }) => change.hunks.some(({ step }) => step === tool.id));
  const summary = lastSummary(items);
  const panel = usePanel("evidence", 280, 200, 560);

  return (
    <>
      <Splitter label={t("resize.evidence")} panel={panel} grows="left" />
      <aside className="evidence" style={{ width: panel.size }} aria-labelledby="evidence-title">
        <div className="strip">
          <h2 id="evidence-title">{t("evidence.title")}</h2>
        </div>
        <div className="evidence-body">
          {plan.length > 0 && (
            <section>
              <h3>{t("evidence.plan")}</h3>
              <ol className="plan">
                {plan.map(({ text, status, current }, i) => {
                  const Mark = current ? ChevronRight : status === "completed" ? Check : Dot;
                  return (
                    <li key={i} className={status} aria-current={current ? "step" : undefined}>
                      <Mark aria-hidden="true" size={13} />
                      {text}
                    </li>
                  );
                })}
              </ol>
            </section>
          )}
          <section>
            <h3>{t("evidence.steps")}</h3>
            {own.length === 0 && <p>{t("evidence.noSteps")}</p>}
            {own.map((item) => (
              <Step key={item.tool.id} item={item} />
            ))}
            {steps.length > own.length && (
              <details>
                <summary>{t("evidence.allSteps", { count: steps.length })}</summary>
                {steps.map((item) => (
                  <Step key={item.tool.id} item={item} />
                ))}
              </details>
            )}
          </section>
          {summary && (
            <>
              <section>
                <h3>{t("evidence.tests")}</h3>
                {summary.tests.length === 0 && <p>{t("evidence.noTests")}</p>}
                {summary.tests.map(({ command, passed }, i) => {
                  const run = findCommand(items, command);
                  return (
                    <div key={i} className={passed ? "test passed" : "test"}>
                      <b>{t(passed ? "evidence.passed" : "evidence.failed")}</b>
                      {run ? <Step item={run} /> : <code>{command}</code>}
                      {!run && <p className="muted">{t("evidence.noRecord")}</p>}
                    </div>
                  );
                })}
              </section>
              {summary.notCovered.length > 0 && (
                <section className="not-covered">
                  <h3>{t("evidence.notCovered")}</h3>
                  {summary.notCovered.map((text, i) => (
                    <p key={i}>{text}</p>
                  ))}
                </section>
              )}
            </>
          )}
        </div>
      </aside>
    </>
  );
}
