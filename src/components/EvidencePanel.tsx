import { Check, ChevronRight, Dot } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Task } from "../backend";
import type { Item } from "../conversation";
import { useTests } from "../evidence";
import ContextTab from "./ContextTab";
import ErrorMessage from "./ErrorMessage";
import Step from "./Step";
import Splitter, { usePanel } from "./Splitter";
import { type Change, findCommand, lastSummary, plansOf, toolItems } from "../review";
import { useApp } from "../run";
import { useStored } from "../stored";
import type { ReviewState } from "../useReview";
import Timeline from "./Timeline";

const tabs = ["evidence", "timeline", "context"] as const;

interface Props {
  task: Task;
  items: Item[];
  /** The change on screen, if there is one. */
  change?: Change;
  review: ReviewState;
  onOpenFile: (path: string) => void;
  /** Shows the task's app: its output and its page. */
  onShowApp: () => void;
}

/** What supports a change: the agent's plan, its steps and its tests. Next to it, the task's history. */
export default function EvidencePanel({ task, items, change, review, onOpenFile, onShowApp }: Props) {
  const { t } = useTranslation();
  const [tab, setTab] = useStored<(typeof tabs)[number]>("touge.inspector", "evidence");
  const plans = change ? plansOf(items, change) : [];
  const root = review.data?.root ?? "";
  const steps = toolItems(items);
  const own = steps.filter(({ tool }) => change?.hunks.some(({ step }) => step === tool.id));
  const summary = lastSummary(items);
  const panel = usePanel("evidence", 280, 200, 560);
  const tests = useTests();
  const { test, verdict } = tests;
  const app = useApp(task);
  const appState = !(app.mine && app.running) ? "stopped" : app.address ? "running" : "noAddress";

  return (
    <>
      <Splitter label={t("resize.evidence")} panel={panel} grows="left" />
      <aside className="evidence" style={{ width: panel.size }} aria-label={t(`evidence.tabs.${tab}`)}>
        <div className="strip">
          <div className="strip-tabs" role="tablist">
            {tabs.map((name) => (
              <button key={name} type="button" role="tab" aria-selected={tab === name} onClick={() => setTab(name)}>
                {t(`evidence.tabs.${name}`)}
              </button>
            ))}
          </div>
        </div>
        {tab === "timeline" && <Timeline task={task} items={items} review={review} />}
        {tab === "context" && <ContextTab items={items} change={change} root={review.data?.root ?? ""} onOpenFile={onOpenFile} />}
        <div className="evidence-body" hidden={tab !== "evidence"}>
          {plans.map((plan, i) => (
            <section key={plan.id ?? i}>
              <h3>{t("evidence.plan")}</h3>
              {"steps" in plan ? (
                <ol className="plan">
                  {plan.steps.map(({ text, status, current }, i) => {
                    const Mark = current ? ChevronRight : status === "completed" ? Check : Dot;
                    return (
                      <li key={i} className={status} aria-current={current ? "step" : undefined}>
                        <Mark aria-hidden="true" size={13} />
                        {text}
                      </li>
                    );
                  })}
                </ol>
              ) : (
                <>
                  {/* The agent's Markdown, as it wrote it. */}
                  <pre className="plan-text">{plan.text}</pre>
                  {plan.path &&
                    // Only a file of the task opens here. Another one is named, and nothing more.
                    (plan.path.startsWith(`${root}/`) ? (
                      <button type="button" className="plan-file" onClick={() => onOpenFile(plan.path!.slice(root.length + 1))}>
                        {plan.path.slice(root.length + 1)}
                      </button>
                    ) : (
                      <code className="plan-file">{plan.path}</code>
                    ))}
                </>
              )}
            </section>
          ))}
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
          <section>
            <h3>{t("evidence.tests")}</h3>
            <div className={`test ${verdict}`}>
              <b>{t(`evidence.checked.${verdict}`)}</b>
              {test && <code>{test.command}</code>}
              {test && !tests.running && test.output && (
                <details className="step">
                  <summary>{t("evidence.output")}</summary>
                  <pre>{test.output}</pre>
                </details>
              )}
              {tests.error !== undefined && <ErrorMessage error={tests.error} />}
              {!tests.running && (
                <button type="button" className="small" disabled={tests.busy} onClick={tests.start}>
                  {t(test ? "tests.again" : "tests.start")}
                </button>
              )}
            </div>
            {summary?.tests.length === 0 && <p>{t("evidence.noTests")}</p>}
            {summary?.tests.map(({ command, passed }, i) => {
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
          <section>
            <h3>{t("evidence.app.title")}</h3>
            <div className={appState === "stopped" ? "test none" : "test app"}>
              <b>{t(`evidence.app.${appState}`)}</b>
              {app.address && <code>{app.address}</code>}
              <button type="button" className="small" onClick={onShowApp}>
                {t(appState === "running" ? "evidence.app.see" : "evidence.app.open")}
              </button>
            </div>
          </section>
          {summary && summary.notCovered.length > 0 && (
            <section className="not-covered">
              <h3>{t("evidence.notCovered")}</h3>
              {summary.notCovered.map((text, i) => (
                <p key={i}>{text}</p>
              ))}
            </section>
          )}
        </div>
      </aside>
    </>
  );
}
