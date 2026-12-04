import { Trash2 } from "lucide-react";
import { type FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Comment } from "../backend";
import { stateOf } from "../review";
import IconButton from "./IconButton";

/** What the user can do to a comment. */
export interface ThreadActions {
  onDeleteComment: (comment: Comment) => void;
  /** Returns whether what the user said was saved. */
  onReplyToComment: (comment: Comment, text: string) => Promise<boolean>;
  onResolveComment: (comment: Comment, resolved: boolean) => void;
}

interface Props extends ThreadActions {
  comment: Comment;
}

/** A comment of the user with what the agent answered and what was said after that. */
export default function CommentNote({ comment, onDeleteComment, onReplyToComment, onResolveComment }: Props) {
  const { t } = useTranslation();
  const [text, setText] = useState("");
  const state = stateOf(comment);

  // One line, so that what is done with does not stand between the user and the code.
  if (state === "resolved") {
    return (
      <div className="comment resolved">
        <b>{t("review.you")}</b>
        <p>{comment.text}</p>
        <small>{t("review.state.resolved")}</small>
        <button type="button" className="small" onClick={() => onResolveComment(comment, false)}>
          {t("review.reopen")}
        </button>
      </div>
    );
  }

  async function reply(event: FormEvent) {
    event.preventDefault();
    if (await onReplyToComment(comment, text.trim())) setText("");
  }

  return (
    <div className="comment thread">
      <div className="said">
        <b>{t("review.you")}</b>
        <p>{comment.text}</p>
        {comment.replies.length === 0 && <small>{t(`review.state.${state}`)}</small>}
        <IconButton label={t("review.deleteComment")} onClick={() => onDeleteComment(comment)}>
          <Trash2 aria-hidden="true" size={13} />
        </IconButton>
      </div>
      {comment.replies.map((reply, i) => (
        <div key={reply.id} className={reply.agent ? "said agent" : "said"}>
          <b>{t(reply.agent ? "review.agent" : "review.you")}</b>
          {/* The agent's words are shown as it wrote them. */}
          <p>{reply.text}</p>
          {i === comment.replies.length - 1 && <small>{t(`review.state.${state}`)}</small>}
        </div>
      ))}
      {/* Before it is sent there is nothing to go on from: the comment itself can be deleted and written again. */}
      {comment.sent && (
        <form className="said" onSubmit={reply}>
          <input
            type="text"
            aria-label={t("review.reply")}
            placeholder={t("review.reply")}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          <button className="small" disabled={text.trim() === ""}>
            {t("review.addReply")}
          </button>
          <button type="button" className="small" onClick={() => onResolveComment(comment, true)}>
            {t("review.resolve")}
          </button>
        </form>
      )}
    </div>
  );
}
