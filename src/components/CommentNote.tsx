import { Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Comment } from "../backend";
import IconButton from "./IconButton";

interface Props {
  comment: Comment;
  onDelete: (comment: Comment) => void;
}

export default function CommentNote({ comment, onDelete }: Props) {
  const { t } = useTranslation();
  return (
    <div className="comment">
      <b>{t("review.you")}</b>
      <p>{comment.text}</p>
      <IconButton label={t("review.deleteComment")} onClick={() => onDelete(comment)}>
        <Trash2 aria-hidden="true" size={13} />
      </IconButton>
    </div>
  );
}
