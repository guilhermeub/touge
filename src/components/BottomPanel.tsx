import { ChevronDown, ChevronUp, Play, Square } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Task } from "../backend";
import { useCommands } from "../commands";
import { useItems, useTests } from "../evidence";
import { toolItems } from "../review";
import { useRun } from "../run";
import { useStored } from "../stored";
import ErrorMessage from "./ErrorMessage";
import IconButton from "./IconButton";
import Output from "./Output";
import Splitter, { usePanel } from "./Splitter";
import Step from "./Step";
import Terminal from "./Terminal";

const tabs = ["output", "tests", "log", "terminal"] as const;

/** The panel below a task's view: what the task's app prints, and a terminal. */
export default function BottomPanel({ task }: { task: Task }) {
  const { t } = useTranslation();
  const { run, mine, running, busy, error, start, stop } = useRun(task);
  const [open, setOpen] = useStored("touge.panel.open", true);
  const [tab, setTab] = useStored<(typeof tabs)[number]>("touge.panel.tab", "output");
  const panel = usePanel("bottom", 168, 80, 600);
  const output = tab === "output";
  const tests = useTests();
  const { test } = tests;
  const steps = toolItems(useItems());

  function show(tab: (typeof tabs)[number]) {
    setTab(tab);
    setOpen(true);
  }

  function runTests() {
    show("tests");
    tests.start();
  }

  useCommands([
    { id: "panel", label: t("palette.togglePanel"), shortcut: "mod+j", run: () => setOpen(!open) },
    { id: "terminal", label: t("palette.terminal"), run: () => show("terminal") },
    tests.running
      ? { id: "stop-tests", label: t("palette.stopTests"), disabled: tests.busy, run: tests.stop }
      : { id: "tests", label: t("palette.tests"), disabled: tests.busy, run: runTests },
  ]);
  const Toggle = open ? ChevronDown : ChevronUp;

  return (
    <section
      className={open ? "bottom" : "bottom closed"}
      style={{ height: open ? panel.size : undefined }}
      aria-label={t("panel.label")}
    >
      {open && <Splitter label={t("resize.panel")} panel={panel} grows="up" />}
      <div className="strip">
        <div className="strip-tabs" role="tablist">
          {tabs.map((name) => (
            <button
              key={name}
              type="button"
              role="tab"
              aria-selected={open && tab === name}
              onClick={() => show(name)}
            >
              {t(`panel.${name}`)}
            </button>
          ))}
        </div>
        {output && mine && <code className="muted">{run.command}</code>}
        {output && mine && (
          <span className={`tool-status ${run.status}`} role="status">
            {t(`run.status.${run.status}`)}
          </span>
        )}
        {tab === "tests" && test && <code className="muted">{test.command}</code>}
        {tab === "tests" && test && (
          <span className={`tool-status ${tests.verdict}`} role="status">
            {t(`tests.verdict.${tests.verdict}`)}
          </span>
        )}
        <div className="spacer" />
        {tab === "tests" &&
          (tests.running ? (
            <IconButton label={t("tests.stop")} disabled={tests.busy} onClick={tests.stop}>
              <Square aria-hidden="true" size={12} />
            </IconButton>
          ) : (
            <IconButton label={t("tests.start")} disabled={tests.busy} onClick={tests.start}>
              <Play aria-hidden="true" size={13} />
            </IconButton>
          ))}
        {output &&
          (mine && running ? (
            <IconButton label={t("run.stop")} disabled={busy} onClick={stop}>
              <Square aria-hidden="true" size={12} />
            </IconButton>
          ) : (
            <IconButton label={t("run.start")} disabled={busy} onClick={start}>
              <Play aria-hidden="true" size={13} />
            </IconButton>
          ))}
        <IconButton label={t(open ? "panel.hide" : "panel.show")} aria-expanded={open} onClick={() => setOpen(!open)}>
          <Toggle aria-hidden="true" size={14} />
        </IconButton>
      </div>
      {open && tab === "terminal" && (
        <div className="bottom-body">
          <Terminal task={task.id} />
        </div>
      )}
      {open && tab === "log" && (
        <div className="bottom-body agent-log">
          {steps.length === 0 && <p className="muted">{t("log.empty")}</p>}
          {steps.map((item) => (
            <Step key={item.tool.id} item={item} />
          ))}
        </div>
      )}
      {open && tab === "tests" && (
        <div className="bottom-body">
          {tests.error !== undefined && <ErrorMessage error={tests.error} />}
          {test ? <Output text={test.output} /> : <p className="muted">{t("tests.empty")}</p>}
        </div>
      )}
      {open && output && (
        <div className="bottom-body">
          {error !== undefined && <ErrorMessage error={error} />}
          {!mine && running && <p className="warning">{t("run.other")}</p>}
          {mine ? <Output text={run.output} /> : <p className="muted">{t("run.empty")}</p>}
        </div>
      )}
    </section>
  );
}
