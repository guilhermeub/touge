import { useEffect, useState } from "react";
import {
  createFile,
  deleteFile,
  listFiles,
  type OpenFile,
  readFile,
  renameFile,
  type Task,
  writeFile,
} from "./backend";

/** A place in a file's text: a line and, on it, what to select. */
export interface Spot {
  line: number;
  /** Where the selection starts, from 1. Without it, the line's start. */
  column?: number;
  /** How many characters to select. */
  length?: number;
}

/** Where to go in a file. */
interface Place {
  path: string;
  spot?: Spot;
}

interface Open extends Place {
  /** Changes when the file is read again, so that the editor starts over. */
  read: number;
  /** Absent until the file is read, and if it cannot be. */
  file?: OpenFile;
  problem?: unknown;
}

/** The files of a task, the one that is open and what the user typed into it. */
export function useEditor(task: Task, onSaved: () => void) {
  const [files, setFiles] = useState<string[]>([]);
  const [open, setOpen] = useState<Open>();
  /** The text in the editor, when it is not what was saved. */
  const [draft, setDraft] = useState<string>();
  /** The file that the user asked for while this one has changes to lose. */
  const [asking, ask] = useState<Place>();
  const [error, setError] = useState<unknown>();
  const [saves, setSaves] = useState(0);
  const { id, status } = task;
  const working = status === "running" || status === "approval";

  // The agent may add and delete files during a turn.
  useEffect(() => {
    listFiles(id).then(setFiles, setError);
  }, [id, working, saves]);

  /** Reads the files again, here and in the review, after the user changed them. */
  function changed() {
    setSaves((saves) => saves + 1);
    onSaved();
  }

  async function load({ path, spot }: Place) {
    const read = (open?.read ?? 0) + 1;
    const isThis = (now?: Open) => now?.path === path && now.read === read;
    setDraft(undefined);
    setError(undefined);
    setOpen({ path, spot, read });
    try {
      const file = await readFile(id, path);
      setOpen((now) => (isThis(now) ? { ...now!, file } : now));
    } catch (problem) {
      setOpen((now) => (isThis(now) ? { ...now!, problem } : now));
    }
  }

  /** Opens a file, at a spot if one is given. Asks first if that loses changes. */
  function show(place: Place) {
    if (place.path === open?.path && open.file) setOpen({ ...open, spot: place.spot && { ...place.spot } });
    else if (draft !== undefined) ask(place);
    else load(place);
  }

  async function save() {
    if (!open?.file || draft === undefined) return;
    try {
      const version = await writeFile(id, open.path, draft, open.file.version);
      setOpen({ ...open, spot: undefined, file: { text: draft, version } });
      setDraft(undefined);
      setError(undefined);
      changed();
    } catch (e) {
      setError(e);
    }
  }

  /** Creates an empty file and opens it. */
  async function create(path: string) {
    await createFile(id, path);
    changed();
    show({ path });
  }

  /** Renames a file. If it is the open one, what the user typed into it stays. */
  async function rename(from: string, to: string) {
    await renameFile(id, from, to);
    changed();
    if (open?.path === from) setOpen({ ...open, path: to, spot: undefined });
  }

  async function remove(path: string) {
    await deleteFile(id, path);
    changed();
    if (open?.path !== path) return;
    setOpen(undefined);
    setDraft(undefined);
    setError(undefined);
  }

  return {
    files,
    open,
    /** What the editor starts with: the open file's text, or what the user typed over it. */
    text: draft ?? open?.file?.text,
    dirty: draft !== undefined,
    error,
    asking,
    show,
    save,
    create,
    rename,
    remove,
    change: (text: string) => setDraft(text === open?.file?.text ? undefined : text),
    /** Reads the open file again and drops what was typed. */
    reload: () => open && load({ path: open.path }),
    discard() {
      if (asking) load(asking);
      ask(undefined);
    },
    keep: () => ask(undefined),
  };
}

export type EditorState = ReturnType<typeof useEditor>;
