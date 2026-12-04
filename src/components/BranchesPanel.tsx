import { Copy, FolderOpen } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { type Branch, type Branches, cleanTask, listBranches, revealTask, type Task, updateTask } from "../backend";
import ErrorMessage from "./ErrorMessage";
import IconButton from "./IconButton";

interface Props {
  tasks: Task[];
  selected?: number;
  onSelect: (id: number) => void;
  /** The task with changes in the editor that are not saved, if there is one. */
  unsaved?: number;
  /** Called after a task's files changed here. */
  onChanged: (id: number) => void;
}

const working = ({ status }: Task) => status === "running" || status === "approval";

/** The branch and the folder of each task, next to the repository's current branch, where an approved task goes. */
export default function BranchesPanel({ tasks, selected, onSelect, unsaved, onChanged }: Props) {
  const { t, i18n } = useTranslation();
  const [data, setData] = useState<Branches>();
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState<number>();
  const [cleaning, setCleaning] = useState<{ task: Task; branch: Branch }>();
  const [reads, setReads] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  // What a task is doing changes what its branch has.
  const states = tasks.map(({ id, status, gone }) => `${id}${status}${gone}`).join();

  useEffect(() => {
    let current = true;
    listBranches().then((branches) => current && setData(branches), setError);
    return () => {
      current = false;
    };
  }, [states, reads]);

  useEffect(() => {
    // The repository may have moved while the user was in another window.
    const read = () => setReads((reads) => reads + 1);
    window.addEventListener("focus", read);
    return () => window.removeEventListener("focus", read);
  }, []);

  async function act(id: number, action: (id: number) => Promise<void>, changes = true) {
    setBusy(id);
    setError(undefined);
    try {
      await action(id);
      if (changes) onChanged(id);
    } catch (e) {
      setError(e);
    }
    setBusy(undefined);
    setReads((reads) => reads + 1);
  }

  async function clean() {
    if (!cleaning) return;
    dialog.current?.close();
    await act(cleaning.task.id, cleanTask, false);
  }

  const megabytes = new Intl.NumberFormat(i18n.language, { style: "unit", unit: "megabyte", maximumFractionDigits: 0 });
  const rows = (data?.branches ?? []).flatMap((branch) => {
    const task = tasks.find(({ id }) => id === branch.task);
    return task && branch.folder ? [{ task, branch }] : [];
  });
  const open = rows.filter(({ task }) => task.status !== "done");
  const delivered = rows.filter(({ task }) => task.status === "done");

  function row({ task, branch }: (typeof rows)[number]) {
    const { ahead, behind, uncommitted, conflicts, pullRequest, size } = branch;
    const done = task.status === "done";
    const blocked = working(task) || unsaved === task.id;
    return (
      <div key={task.id} className="branch">
        <button type="button" className="row" aria-current={task.id === selected} onClick={() => onSelect(task.id)}>
          <span className="name">{task.title}</span>
        </button>
        <code>{task.branch}</code>
        <p>
          {behind > 0 && <span>{t("branches.behind", { count: behind })}</span>}
          {ahead > 0 && <span>{t("branches.ahead", { count: ahead })}</span>}
          {uncommitted && <span>{t("branches.uncommitted")}</span>}
          {behind === 0 && ahead === 0 && !uncommitted && <span>{t("branches.same")}</span>}
          {pullRequest && <span>{t("branches.pullRequest")}</span>}
          {size != null && <span>{megabytes.format(size / 1e6)}</span>}
        </p>
        {!done && conflicts.length > 0 && <p className="warning">{t("branches.conflicts", { count: conflicts.length })}</p>}
        <div className="branch-actions">
          {!done && behind > 0 && conflicts.length === 0 && (
            <button
              type="button"
              className="small"
              disabled={blocked || busy !== undefined}
              title={unsaved === task.id ? t("branches.unsaved") : undefined}
              onClick={() => act(task.id, updateTask)}
            >
              {t("branches.update", { target: data?.target })}
            </button>
          )}
          {done && (ahead === 0 || pullRequest) && (
            <button
              type="button"
              className="small"
              disabled={busy !== undefined}
              onClick={() => {
                setCleaning({ task, branch });
                dialog.current?.showModal();
              }}
            >
              {t("branches.clean")}
            </button>
          )}
          <div className="spacer" />
          <IconButton label={t("branches.copy")} onClick={() => navigator.clipboard.writeText(task.branch).catch(setError)}>
            <Copy aria-hidden="true" size={13} />
          </IconButton>
          <IconButton label={t("branches.reveal")} onClick={() => revealTask(task.id).catch(setError)}>
            <FolderOpen aria-hidden="true" size={13} />
          </IconButton>
        </div>
      </div>
    );
  }

  return (
    <nav className="branches" aria-label={t("branches.label")}>
      {error !== undefined && <ErrorMessage error={error} />}
      {data && (
        <p className="target">
          {data.target ? (
            <>
              {t("branches.target")} <code>{data.target}</code>
            </>
          ) : (
            t("branches.detached")
          )}
        </p>
      )}
      {data && rows.length === 0 && <p className="muted hint">{t("branches.empty")}</p>}
      {open.length > 0 && (
        <section>
          <h3>
            {t("branches.open")} <span>{open.length}</span>
          </h3>
          {open.map(row)}
        </section>
      )}
      {delivered.length > 0 && (
        <section>
          <h3>
            {t("branches.delivered")} <span>{delivered.length}</span>
          </h3>
          {delivered.map(row)}
        </section>
      )}
      <dialog ref={dialog} aria-labelledby="clean-title">
        <h2 id="clean-title">{t("branches.cleanTitle")}</h2>
        <p>{t("branches.cleanWarning")}</p>
        {cleaning?.branch.uncommitted && <p className="warning">{t("branches.cleanUncommitted")}</p>}
        <code className="chip">{cleaning?.task.branch}</code>
        <div className="choices">
          <button type="button" autoFocus onClick={() => dialog.current?.close()}>
            {t("branches.cleanCancel")}
          </button>
          <button type="button" className="danger" onClick={clean}>
            {t("branches.cleanConfirm")}
          </button>
        </div>
      </dialog>
    </nav>
  );
}
