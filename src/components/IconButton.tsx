import type { ButtonHTMLAttributes } from "react";

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Says what the icon means: read aloud, and shown when the pointer rests on it. */
  label: string;
}

/** A button that shows only an icon. */
export default function IconButton({ label, children, ...rest }: Props) {
  return (
    <button type="button" className="icon" aria-label={label} title={label} {...rest}>
      {children}
    </button>
  );
}
