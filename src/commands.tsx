import { createContext, type ReactNode, useContext, useEffect, useMemo, useRef, useState } from "react";
import CommandPalette from "./components/CommandPalette";

/** Something the user can do from the command palette, and maybe from the keyboard. */
export interface Command {
  id: string;
  /** Tasks and files are listed apart from the other commands. */
  group?: "task" | "file";
  label: string;
  /** Shown after the label, such as a task's state. */
  detail?: string;
  /** Keys joined by `+`, such as `mod+k`, `mod+shift+f` or `j`. `mod` is ⌘ on macOS and Ctrl elsewhere. */
  shortcut?: string;
  disabled?: boolean;
  run: () => void;
}

interface Registry {
  /** The commands of each mounted component that offers some. */
  lists: Map<object, Command[]>;
  openPalette: () => void;
}

const RegistryContext = createContext<Registry | null>(null);

export const isMac = () => document.documentElement.dataset.platform === "mac";

/** How a shortcut is written on this system. */
export function printShortcut(shortcut: string) {
  const names: Record<string, string> = isMac()
    ? { mod: "⌘", shift: "⇧", enter: "↵" }
    : { mod: "Ctrl", shift: "Shift", enter: "Enter" };
  const keys = shortcut.split("+").map((key) => names[key] ?? key.toUpperCase());
  return keys.join(isMac() ? "" : "+");
}

function matches(event: KeyboardEvent, shortcut: string) {
  const keys = shortcut.split("+");
  const mod = isMac() ? event.metaKey : event.ctrlKey;
  const others = isMac() ? event.ctrlKey : event.metaKey;
  return (
    event.key.toLowerCase() === keys.at(-1) &&
    mod === keys.includes("mod") &&
    event.shiftKey === keys.includes("shift") &&
    !others &&
    !event.altKey
  );
}

/** Whether the keys that the user presses are text for this element. */
function takesText(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLInputElement) return !["radio", "checkbox", "button"].includes(target.type);
  return target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement || target.isContentEditable;
}

/** Collects the commands that the components on screen offer, and runs them by their shortcuts. */
export function CommandsProvider({ children }: { children: ReactNode }) {
  const lists = useRef(new Map<object, Command[]>()).current;
  const [palette, showPalette] = useState(false);
  const registry = useMemo(() => ({ lists, openPalette: () => showPalette(true) }), [lists]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      // A dialog, the palette included, has the keyboard to itself.
      if (event.defaultPrevented || document.querySelector("dialog[open]")) return;
      if (matches(event, "mod+k")) {
        event.preventDefault();
        return showPalette(true);
      }
      // Outside macOS the shortcuts use Ctrl, which in a terminal belongs to the shell.
      if (!isMac() && event.target instanceof Element && event.target.closest(".xterm")) return;
      const typing = takesText(event.target);
      const command = [...lists.values()].flat().find(({ shortcut }) => {
        if (!shortcut || !matches(event, shortcut)) return false;
        // A letter alone is a shortcut only where it cannot be text, and so is Enter.
        return !typing || (shortcut.includes("mod") && !shortcut.endsWith("enter"));
      });
      if (!command) return;
      event.preventDefault();
      if (!command.disabled) command.run();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lists]);

  return (
    <RegistryContext value={registry}>
      {children}
      {palette && <CommandPalette commands={[...lists.values()].flat()} onClose={() => showPalette(false)} />}
    </RegistryContext>
  );
}

/** Offers `commands` while the component is on screen. */
export function useCommands(commands: Command[]) {
  const registry = useContext(RegistryContext);
  const key = useRef({}).current;

  // After every render, so that the commands act on what is on screen now.
  useEffect(() => {
    registry?.lists.set(key, commands);
  });
  useEffect(() => () => void registry?.lists.delete(key), [registry, key]);
}

export const useOpenPalette = () => useContext(RegistryContext)?.openPalette;

/** Runs a command that some component on screen offers, by its id. */
export function useRun() {
  const registry = useContext(RegistryContext);
  return (id: string) => {
    const command = [...(registry?.lists.values() ?? [])].flat().find((command) => command.id === id);
    if (command && !command.disabled) command.run();
  };
}
