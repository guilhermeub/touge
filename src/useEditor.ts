import { useEffect, useState } from "react";
import { listFiles, type OpenFile, readFile, type Task, writeFile } from "./backend";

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
      setSaves((saves) => saves + 1);
      onSaved();
    } catch (e) {
      setError(e);
    }
  }

  return {
    files,
    open,
    dirty: draft !== undefined,
    error,
    asking,
    show,
    save,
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
