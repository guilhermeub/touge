import { useTranslation } from "react-i18next";
import type { Task } from "../backend";
import BottomPanel from "../components/BottomPanel";
import ChangedFiles from "../components/ChangedFiles";
import ErrorMessage from "../components/ErrorMessage";
import TaskBar, { type View } from "../components/TaskBar";
import type { ReviewState } from "../useReview";

interface Props {
  task: Task;
  review: ReviewState;
  onView: (view: View) => void;
  /** Shows the file's changes in the review. */
  onFile: (file: string) => void;
}

/** Lists the files that the task changed. */
export default function Files({ task, review, onView, onFile }: Props) {
  const { t } = useTranslation();
  const { data, error, hunks } = review;

  return (
    <main className="files-view">
      <TaskBar task={task} view="files" onView={onView} />
      <div className="files-body">
        {error !== undefined && <ErrorMessage error={error} />}
        {data && hunks.length === 0 && <p className="muted">{t("review.empty")}</p>}
        {hunks.length > 0 && (
          <>
            <p className="muted">{t("files.hint")}</p>
            <ChangedFiles hunks={hunks} onSelect={onFile} />
          </>
        )}
      </div>
      <BottomPanel task={task} />
    </main>
  );
}
