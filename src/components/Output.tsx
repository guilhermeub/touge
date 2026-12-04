import { useEffect, useRef } from "react";

/** What a command printed. Follows the last line. */
export default function Output({ text }: { text: string }) {
  const output = useRef<HTMLPreElement>(null);

  useEffect(() => {
    output.current?.scrollTo({ top: output.current.scrollHeight });
  }, [text]);

  return (
    <pre className="output" ref={output}>
      {text}
    </pre>
  );
}
