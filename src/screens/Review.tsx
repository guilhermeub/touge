import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { type Review as Data, reviewTask, setReviewed, type Task } from "../backend";
import ChangeCard from "../components/ChangeCard";
import ErrorMessage from "../components/ErrorMessage";
import TaskHeader, { type View } from "../components/TaskHeader";
import Totals from "../components/Totals";
import type { Item } from "../conversation";
import { type Change, count, groupBySteps } from "../review";

interface Props {
  task: Task;
  items: Item[];
  onView: (view: View) => void;
}

export default function Review({ task, items, onView }: Props) {
  const { t } = useTranslation();
  const [data, setData] = useState<Data>();
  const [error, setError] = useState<unknown>();
  /** `undefined` opens the first change to review, and `null` none. */
  const [selected, select] = useState<string | null>();
  const { id, status } = task;
  const working = status === "running" || status === "approval";

  useEffect(() => {
    let current = true;
    reviewTask(id).then((data) => {
      if (!current) return;
      setData(data);
      setError(undefined);
    }, setError);
    return () => {
      current = false;
    };
    // Reads the changes again when the agent starts or ends a turn.
  }, [id, working]);

  const hunks = data?.hunks ?? [];
  const changes = groupBySteps(hunks, items);
  const isReviewed = (change: Change) => change.hunks.every((hunk) => data?.reviewed.includes(hunk.id));
  const open = selected === undefined ? changes.find((change) => !isReviewed(change))?.id : selected;

  async function mark(change: Change, reviewed: boolean) {
    const ids = change.hunks.map((hunk) => hunk.id);
    try {
      await setReviewed(id, ids, reviewed);
    } catch (e) {
      return setError(e);
    }
    setData((data) => {
      if (!data) return data;
      const others = data.reviewed.filter((hunk) => !ids.includes(hunk));
      return { ...data, reviewed: reviewed ? [...others, ...ids] : others };
    });
    if (reviewed) select(undefined);
  }

  return (
    <main className="review">
      <TaskHeader task={task} view="review" onView={onView}>
        {hunks.length > 0 && (
          <span>
            <Totals hunks={hunks} /> {t("review.inFiles", { count: count(hunks).files })}
          </span>
        )}
      </TaskHeader>
      <div className="changes">
        {error !== undefined && <ErrorMessage error={error} />}
        {working && <p className="muted">{t("review.working")}</p>}
        {data && changes.length === 0 && <p className="muted">{t("review.empty")}</p>}
        {changes.length > 0 && (
          <h2>
            {t("review.byStep")}{" "}
            <span>
              {t("review.progress", {
                done: changes.filter(isReviewed).length,
                total: changes.length,
              })}
            </span>
          </h2>
        )}
        {changes.map((change) => (
          <ChangeCard
            key={change.id}
            change={change}
            reviewed={isReviewed(change)}
            open={change.id === open}
            onToggle={() => select(change.id === open ? null : change.id)}
            onReviewed={(reviewed) => mark(change, reviewed)}
          />
        ))}
      </div>
    </main>
  );
}
