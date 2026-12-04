import { type SubmitEvent, useState } from "react";
import { useTranslation } from "react-i18next";

interface Props {
  line: number;
  onSave: (text: string) => void;
  onCancel: () => void;
}

export default function CommentField({ line, onSave, onCancel }: Props) {
  const { t } = useTranslation();
  const [text, setText] = useState("");
  // Line 0 is the whole file.
  const label = line === 0 ? t("review.commentFile") : t("review.comment", { line });

  function onSubmit(event: SubmitEvent) {
    event.preventDefault();
    onSave(text.trim());
  }

  return (
    <form
      className="comment"
      onSubmit={onSubmit}
      onKeyDown={(event) => event.key === "Escape" && onCancel()}
    >
      <input
        type="text"
        aria-label={label}
        placeholder={label}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <button disabled={text.trim() === ""}>{t("review.addComment")}</button>
    </form>
  );
}
