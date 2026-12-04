import { type KeyboardEvent, type PointerEvent, useRef } from "react";
import { useStored } from "../stored";

/** A panel's size in pixels, kept between sessions under `name`. */
export function usePanel(name: string, initial: number, min: number, max: number) {
  const [stored, store] = useStored(`touge.size.${name}`, initial);
  const clamp = (size: number) => Math.round(Math.min(max, Math.max(min, size)));
  return { size: clamp(stored), min, max, resize: (size: number) => store(clamp(size)) };
}

interface Props {
  label: string;
  panel: ReturnType<typeof usePanel>;
  /** Where the pointer moves to make the panel larger. */
  grows: "right" | "left" | "up";
}

/** The edge of a panel. Dragging it, or the arrow keys, change the panel's size. */
export default function Splitter({ label, panel, grows }: Props) {
  const drag = useRef<{ from: number; size: number }>(undefined);
  const upright = grows !== "up";
  const sign = grows === "right" ? 1 : -1;
  const at = (event: PointerEvent) => (upright ? event.clientX : event.clientY);

  function onPointerDown(event: PointerEvent) {
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { from: at(event), size: panel.size };
  }

  function onPointerMove(event: PointerEvent) {
    if (drag.current) panel.resize(drag.current.size + sign * (at(event) - drag.current.from));
  }

  function onKeyDown(event: KeyboardEvent) {
    const steps: Record<string, number> = upright
      ? { ArrowRight: sign, ArrowLeft: -sign }
      : { ArrowUp: 1, ArrowDown: -1 };
    const step = steps[event.key];
    if (!step) return;
    event.preventDefault();
    panel.resize(panel.size + step * 16);
  }

  return (
    <div
      className={upright ? "splitter upright" : "splitter"}
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation={upright ? "vertical" : "horizontal"}
      aria-valuenow={panel.size}
      aria-valuemin={panel.min}
      aria-valuemax={panel.max}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={() => (drag.current = undefined)}
      onPointerCancel={() => (drag.current = undefined)}
      onKeyDown={onKeyDown}
    />
  );
}
