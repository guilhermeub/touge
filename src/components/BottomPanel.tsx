import { ChevronDown, ChevronUp, Play, Square } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Task } from "../backend";
import { useCommands } from "../commands";
import { useRun } from "../run";
import { useStored } from "../stored";
import ErrorMessage from "./ErrorMessage";
import IconButton from "./IconButton";
import Output from "./Output";
import Splitter, { usePanel } from "./Splitter";

/** The panel below a task's view. Shows what the task's app prints. */
export default function BottomPanel({ task }: { task: Task }) {
  const { t } = useTranslation();
  const { run, mine, running, busy, error, start, stop } = useRun(task);
  const [open, setOpen] = useStored("touge.panel.open", true);
  const panel = usePanel("bottom", 168, 80, 600);
  useCommands([{ id: "panel", label: t("palette.togglePanel"), shortcut: "mod+j", run: () => setOpen(!open) }]);
  const Toggle = open ? ChevronDown : ChevronUp;

  return (
    <section
      className={open ? "bottom" : "bottom closed"}
      style={{ height: open ? panel.size : undefined }}
      aria-labelledby="bottom-title"
    >
      {open && <Splitter label={t("resize.panel")} panel={panel} grows="up" />}
      <div className="strip">
        <h2 id="bottom-title">{t("panel.output")}</h2>
        {mine && <code className="muted">{run.command}</code>}
        {mine && (
          <span className={`tool-status ${run.status}`} role="status">
            {t(`run.status.${run.status}`)}
          </span>
        )}
        <div className="spacer" />
        {mine && running ? (
          <IconButton label={t("run.stop")} disabled={busy} onClick={stop}>
            <Square aria-hidden="true" size={12} />
          </IconButton>
        ) : (
          <IconButton label={t("run.start")} disabled={busy} onClick={start}>
            <Play aria-hidden="true" size={13} />
          </IconButton>
        )}
        <IconButton label={t(open ? "panel.hide" : "panel.show")} aria-expanded={open} onClick={() => setOpen(!open)}>
          <Toggle aria-hidden="true" size={14} />
        </IconButton>
      </div>
      {open && (
        <div className="bottom-body">
          {error !== undefined && <ErrorMessage error={error} />}
          {!mine && running && <p className="warning">{t("run.other")}</p>}
          {mine ? <Output text={run.output} /> : <p className="muted">{t("run.empty")}</p>}
        </div>
      )}
    </section>
  );
}
