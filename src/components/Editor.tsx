import { indentWithTab } from "@codemirror/commands";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { keymap } from "@codemirror/view";
import { basicSetup, EditorView } from "codemirror";
import { useEffect, useRef } from "react";
import { kinds, languageOf } from "../highlight";
import type { Spot } from "../useEditor";

const theme = EditorView.theme(
  {
    "&": { height: "100%", backgroundColor: "var(--ground)", color: "var(--text)", fontSize: "12px" },
    "&.cm-focused": { outline: "none" },
    ".cm-scroller": { fontFamily: "var(--mono)", lineHeight: "20px", fontVariantLigatures: "none" },
    ".cm-gutters": { border: "none", backgroundColor: "var(--ground)", color: "var(--faint)" },
    ".cm-lineNumbers .cm-gutterElement": { minWidth: "38px", padding: "0 8px 0 0" },
    ".cm-activeLine": { backgroundColor: "rgb(255 255 255 / 4%)" },
    ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--text)" },
    ".cm-cursor": { borderLeftColor: "var(--text)" },
    "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground": {
      backgroundColor: "var(--selected)",
    },
    ".cm-panels": { backgroundColor: "var(--surface)", color: "var(--text)" },
    ".cm-tooltip": { border: "1px solid var(--border-strong)", backgroundColor: "var(--surface)" },
  },
  { dark: true },
);

/** The same colors as in the diff. */
const colors = HighlightStyle.define(
  kinds.map(({ name, tags }) => ({ tag: tags, color: `var(--${name === "comment" ? "faint" : name})` })),
);

export interface Cursor {
  line: number;
  column: number;
}

interface Props {
  path: string;
  /** The text to start with. Later values are ignored: give a new `key` to start over. */
  text: string;
  /** Goes there when it is set or changes. */
  spot?: Spot;
  label: string;
  onChange: (text: string) => void;
  onCursor: (cursor: Cursor) => void;
}

/** A code editor for one file. */
export default function Editor({ path, text, spot, label, onChange, onCursor }: Props) {
  const parent = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView>(undefined);
  const handlers = useRef({ onChange, onCursor });
  handlers.current = { onChange, onCursor };

  useEffect(() => {
    const report = (state: EditorState) => {
      const head = state.selection.main.head;
      const at = state.doc.lineAt(head);
      handlers.current.onCursor({ line: at.number, column: head - at.from + 1 });
    };
    const state = EditorState.create({
      doc: text,
      extensions: [
        basicSetup,
        keymap.of([indentWithTab]),
        theme,
        syntaxHighlighting(colors),
        languageOf(path)?.support ?? [],
        // Saves the file with the line endings it came with.
        text.includes("\r\n") ? EditorState.lineSeparator.of("\r\n") : [],
        EditorView.contentAttributes.of({ "aria-label": label }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) handlers.current.onChange(update.state.sliceDoc());
          if (update.selectionSet || update.docChanged) report(update.state);
        }),
      ],
    });
    view.current = new EditorView({ state, parent: parent.current! });
    report(state);
    return () => view.current?.destroy();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only once: the editor keeps the text from here on.
  }, []);

  useEffect(() => {
    const editor = view.current;
    if (!editor || !spot) return;
    const line = editor.state.doc.line(Math.min(Math.max(spot.line, 1), editor.state.doc.lines));
    const anchor = Math.min(line.from + (spot.column ?? 1) - 1, line.to);
    const head = Math.min(anchor + (spot.length ?? 0), line.to);
    editor.dispatch({ selection: { anchor, head }, effects: EditorView.scrollIntoView(anchor, { y: "center" }) });
    editor.focus();
  }, [spot]);

  return <div className="editor" ref={parent} />;
}
