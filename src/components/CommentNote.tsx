import { useTranslation } from "react-i18next";
import type { Comment } from "../backend";

interface Props {
  comment: Comment;
  onDelete: (comment: Comment) => void;
}

export default function CommentNote({ comment, onDelete }: Props) {
  const { t } = useTranslation();
  return (
    <div className="comment">
      <p>{comment.text}</p>
      <button type="button" onClick={() => onDelete(comment)}>
        {t("review.deleteComment")}
      </button>
    </div>
  );
}
