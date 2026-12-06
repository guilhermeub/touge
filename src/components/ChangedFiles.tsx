import { useId } from "react";
import { useTranslation } from "react-i18next";
import type { Hunk } from "../backend";
import FileIcon from "./FileIcon";
import Totals from "./Totals";

/** Groups `items` by `key`, in the order that the keys first appear. */
export function group<T>(items: T[], key: (item: T) => string) {
  const groups = new Map<string, T[]>();
  for (const item of items) groups.set(key(item), [...(groups.get(key(item)) ?? []), item]);
  return groups;
}

interface Props {
  hunks: Hunk[];
  /** The files of the change on screen. */
  shown?: string[];
  onSelect: (file: string) => void;
}

/** The files that the task changed, under their folders. */
export default function ChangedFiles({ hunks, shown = [], onSelect }: Props) {
  const { t } = useTranslation();
  const title = useId();
  const files = group(hunks, ({ file }) => file);
  const folders = group([...files.keys()], (file) => file.slice(0, Math.max(file.lastIndexOf("/"), 0)));

  return (
    <section className="files" aria-labelledby={title}>
      <div className="panel-head">
        <h2 id={title}>
          {t("files.changed")} <span>{files.size}</span>
        </h2>
      </div>
      {[...folders].map(([folder, members]) => (
        <div key={folder} className="folder">
          {folder && <div className="folder-name">{folder}</div>}
          {members.map((file) => (
            <button
              key={file}
              type="button"
              className="row"
              aria-current={shown.includes(file)}
              onClick={() => onSelect(file)}
            >
              <FileIcon path={file} />
              <span className="name">{file.slice(folder ? folder.length + 1 : 0)}</span>
              <Totals hunks={files.get(file)!} />
            </button>
          ))}
        </div>
      ))}
    </section>
  );
}
