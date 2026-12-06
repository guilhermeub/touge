import { Braces, CodeXml, Database, File, FileText, Image, Lock, type LucideIcon, Settings, Terminal } from "lucide-react";
import { type Glyph, iconOf } from "../fileIcons";

const drawings: Record<Glyph, LucideIcon> = {
  braces: Braces,
  text: FileText,
  image: Image,
  database: Database,
  terminal: Terminal,
  settings: Settings,
  lock: Lock,
  markup: CodeXml,
  file: File,
};

/** A small mark before a file's name that tells its kind at a glance. The name already says it, so it is hidden from readers. */
export default function FileIcon({ path }: { path: string }) {
  const { family, glyph, letters } = iconOf(path);
  const Drawing = glyph && drawings[glyph];

  return (
    <span className={`file-icon ${family}`} aria-hidden="true">
      {Drawing ? <Drawing size={13} /> : letters}
    </span>
  );
}
