import { ChevronDown, ChevronRight, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Hunk } from "../backend";
import FileIcon from "./FileIcon";
import IconButton from "./IconButton";
import Splitter, { usePanel } from "./Splitter";
import Totals from "./Totals";

interface Folder {
  folders: Map<string, Folder>;
  /** Names of the files in the folder. */
  files: string[];
}

function tree(paths: string[]) {
  const root: Folder = { folders: new Map(), files: [] };
  for (const path of paths) {
    const parts = path.split("/");
    let folder = root;
    for (const part of parts.slice(0, -1)) {
      if (!folder.folders.has(part)) folder.folders.set(part, { folders: new Map(), files: [] });
      folder = folder.folders.get(part)!;
    }
    folder.files.push(parts.at(-1)!);
  }
  return root;
}

/** The folders that contain `path`, outermost first. */
const parents = (path: string) => path.split("/").slice(0, -1).map((_, i, parts) => parts.slice(0, i + 1).join("/"));

interface Props {
  files: string[];
  /** The task's changes, to mark the files they are in. */
  hunks: Hunk[];
  selected?: string;
  onSelect: (file: string) => void;
  onCreate: () => void;
  onRename: (file: string) => void;
  onDelete: (file: string) => void;
}

/** The task's files in their folders. Folders with changes start open. */
export default function FileTree({ files, hunks, selected, onSelect, onCreate, onRename, onDelete }: Props) {
  const { t } = useTranslation();
  const panel = usePanel("files", 240, 160, 480);
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const changed = new Set(hunks.flatMap(({ file }) => parents(file)));
  const isOpen = (path: string) => toggled[path] ?? (changed.has(path) || (selected?.startsWith(`${path}/`) ?? false));

  function rows(folder: Folder, prefix: string, depth: number) {
    const indent = { paddingLeft: 8 + depth * 12 };
    return (
      <>
        {[...folder.folders].map(([name, child]) => {
          const path = prefix + name;
          const open = isOpen(path);
          const Mark = open ? ChevronDown : ChevronRight;
          return (
            <div key={path} role="group" aria-label={path}>
              <button
                type="button"
                className="row"
                style={indent}
                aria-expanded={open}
                onClick={() => setToggled({ ...toggled, [path]: !open })}
              >
                <Mark aria-hidden="true" size={12} />
                <span className="name">{name}</span>
              </button>
              {open && rows(child, `${path}/`, depth + 1)}
            </div>
          );
        })}
        {folder.files.map((name) => {
          const path = prefix + name;
          return (
            <div key={path} className="file">
              <button
                type="button"
                className="row"
                style={indent}
                aria-current={path === selected}
                onClick={() => onSelect(path)}
              >
                <FileIcon path={path} />
                <span className="name">{name}</span>
                <Totals hunks={hunks.filter(({ file }) => file === path)} />
              </button>
              <IconButton label={t("files.rename", { file: name })} onClick={() => onRename(path)}>
                <Pencil aria-hidden="true" size={12} />
              </IconButton>
              <IconButton label={t("files.delete", { file: name })} onClick={() => onDelete(path)}>
                <Trash2 aria-hidden="true" size={12} />
              </IconButton>
            </div>
          );
        })}
      </>
    );
  }

  return (
    <>
      <nav className="files tree" style={{ width: panel.size }} aria-label={t("views.files")}>
        <div className="panel-head">
          <h2>{t("views.files")}</h2>
          <button type="button" className="small" onClick={onCreate}>
            <Plus aria-hidden="true" size={12} />
            {t("files.new")}
          </button>
        </div>
        {rows(tree(files), "", 0)}
      </nav>
      <Splitter label={t("resize.files")} panel={panel} grows="right" />
    </>
  );
}
