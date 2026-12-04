import { useTranslation } from "react-i18next";
import { contextOf } from "../context";
import type { Item } from "../conversation";
import type { Change } from "../review";
import Step from "./Step";

interface Props {
  items: Item[];
  /** The change on screen, if there is one. */
  change?: Change;
  /** The task's folder. */
  root: string;
  onOpenFile: (path: string) => void;
}

/** What the agent looked at before it made a change, as far as its steps tell. */
export default function ContextTab({ items, change, root, onOpenFile }: Props) {
  const { t } = useTranslation();
  if (!change) return <Note text={t("context.none")} />;
  const { recorded, requests, read, searches, commands, unread } = contextOf(items, change, root);
  if (requests.length === 0) return <Note text={t("context.noSteps")} />;

  const files = (paths: string[]) => (
    <ul className="paths">
      {paths.map((path) => (
        <li key={path}>
          <button type="button" title={path} onClick={() => onOpenFile(path)}>
            {path}
          </button>
        </li>
      ))}
    </ul>
  );
  return (
    <div className="evidence-body context">
      <section>
        <h3>{t("context.requests")}</h3>
        {requests.map((text, i) => (
          <p key={i} className="request">
            {text}
          </p>
        ))}
      </section>
      {!recorded && <p className="muted">{t("context.unrecorded")}</p>}
      {recorded && (
        <section>
          <h3>{t("context.read")}</h3>
          {read.length === 0 ? <p>{t("context.noRead")}</p> : files(read)}
        </section>
      )}
      {recorded && unread.length > 0 && (
        <section>
          <h3>{t("context.unread")}</h3>
          {files(unread)}
          <p className="muted">{t("context.unreadNote")}</p>
        </section>
      )}
      {searches.length > 0 && (
        <section>
          <h3>{t("context.searches")}</h3>
          {searches.map((item) => (
            <Step key={item.tool.id} item={item} />
          ))}
        </section>
      )}
      {commands.length > 0 && (
        <section>
          <h3>{t("context.commands")}</h3>
          {commands.map((item) => (
            <Step key={item.tool.id} item={item} />
          ))}
        </section>
      )}
    </div>
  );
}

const Note = ({ text }: { text: string }) => (
  <div className="evidence-body context">
    <p className="muted">{text}</p>
  </div>
);
