import { type FormEvent, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Field, QuestionReply } from "../backend";
import type { QuestionItem } from "../conversation";
import { answer, type Draft, page, problem, said, start } from "../question";
import ErrorMessage from "./ErrorMessage";

interface Props {
  item: QuestionItem;
  /** The name of the agent that asks. */
  agent: string | null;
  onReply: (id: string, reply: QuestionReply) => Promise<void>;
}

/** A question of the agent: a form while it waits, and then what the user did with it. */
export default function Question({ item, agent, onReply }: Props) {
  const { t } = useTranslation();
  const id = useId();
  const [draft, setDraft] = useState<Draft>(() => start(item.fields));
  // Nothing is called wrong before the user tries to send it.
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<unknown>();
  const asks = t("question.asks", { agent: agent ?? t("question.agent") });
  const parts = item.link ? page(item.link) : undefined;
  // Text and never a link: only the button opens it, after the user read where it leads.
  const address = item.link && (
    <p className="page">
      {parts ? (
        <>
          {parts.before}
          <b>{parts.host}</b>
          {parts.after}
        </>
      ) : (
        item.link
      )}
    </p>
  );

  if (!item.shown) {
    return (
      <section className="ask closed">
        <p className="muted">{t(item.link ? "question.link.refused" : "question.unknown")}</p>
        <p>{item.message}</p>
        {address}
      </section>
    );
  }

  if (item.reply) {
    const values = item.reply.action === "accept" ? Object.entries(item.reply.values) : [];
    // Done some other way while the question waited here.
    const elsewhere = item.reply.action === "cancel" && item.finished;
    const refused = item.reply.action === "decline" && item.link;
    const outcome = elsewhere
      ? "question.link.elsewhere"
      : refused
        ? "question.link.declined"
        : (`question.reply.${item.reply.action}` as const);
    return (
      <section className="ask closed">
        <p className="muted">{asks}</p>
        <p>{item.message}</p>
        {address}
        <p className="muted">{t(outcome)}</p>
        {item.reply.action === "open" && (
          <p className="muted">{t(item.finished ? "question.link.finished" : "question.link.waiting")}</p>
        )}
        {values.length > 0 && (
          <dl>
            {values.map(([name, value]) => {
              const field = item.fields.find((field) => field.name === name);
              return (
                <div key={name}>
                  <dt>{field?.title ?? name}</dt>
                  <dd>{typeof value === "boolean" ? t(value ? "question.yes" : "question.no") : said(field, value)}</dd>
                </div>
              );
            })}
          </dl>
        )}
      </section>
    );
  }

  if (item.link) {
    return (
      <section className="ask">
        <p className="muted">{asks}</p>
        <p>{item.message}</p>
        <p className="muted">{t("question.link.leads")}</p>
        {address}
        {parts?.odd && <p className="wrong">{t("question.link.odd", { host: parts.host })}</p>}
        {error !== undefined && <ErrorMessage error={error} />}
        <div className="choices">
          <button
            type="button"
            className="primary"
            onClick={() => {
              setError(undefined);
              onReply(item.id, { action: "open" }).catch(setError);
            }}
          >
            {t("question.link.open")}
          </button>
          <button type="button" onClick={() => onReply(item.id, { action: "decline" })}>
            {t("question.link.decline")}
          </button>
        </div>
      </section>
    );
  }

  const set = (name: string, value: Draft[string]) => setDraft({ ...draft, [name]: value });

  function send(event: FormEvent) {
    event.preventDefault();
    setTried(true);
    if (item.fields.some((field) => problem(field, draft[field.name]))) return;
    onReply(item.id, { action: "accept", values: answer(item.fields, draft) });
  }

  function control(field: Field, key: string, wrong: boolean) {
    const value = draft[field.name];
    const common = { id: key, "aria-invalid": wrong || undefined, "aria-describedby": `${key}-about` };
    switch (field.kind) {
      case "toggle":
        return null;
      case "choice":
        return (
          <select {...common} value={value as string} onChange={(event) => set(field.name, event.target.value)}>
            <option value="">{t("question.choose")}</option>
            {field.options.map((option) => (
              <option key={option.value} value={option.value} title={option.description}>
                {option.title}
              </option>
            ))}
          </select>
        );
      case "choices":
        return (
          <div className="options" role="group" aria-labelledby={`${key}-label`} aria-describedby={`${key}-about`}>
            {field.options.map((option) => {
              const chosen = (value as string[]).includes(option.value);
              const others = (value as string[]).filter((other) => other !== option.value);
              return (
                <label key={option.value} className="check" title={option.description}>
                  <input
                    type="checkbox"
                    checked={chosen}
                    onChange={() => set(field.name, chosen ? others : [...others, option.value])}
                  />
                  {option.title}
                </label>
              );
            })}
          </div>
        );
      case "number":
        return (
          <input
            {...common}
            inputMode={field.integer ? "numeric" : "decimal"}
            value={value as string}
            onChange={(event) => set(field.name, event.target.value)}
          />
        );
      case "text": {
        const types = { email: "email", uri: "url", date: "date", dateTime: "datetime-local" };
        const type = field.format ? types[field.format] : "text";
        return (
          <input
            {...common}
            type={type}
            spellCheck={false}
            value={value as string}
            onChange={(event) => set(field.name, event.target.value)}
          />
        );
      }
    }
  }

  return (
    // The browser's own checks are off: Touge says what is wrong in its own words.
    <form className="ask" noValidate onSubmit={send}>
      <p className="muted">{asks}</p>
      {item.title && <b>{item.title}</b>}
      <p>{item.message}</p>
      {item.fields.map((field) => {
        const key = `${id}-${field.name}`;
        const found = tried ? problem(field, draft[field.name]) : undefined;
        const label = (
          <>
            {field.title ?? field.name}
            {!field.required && field.kind !== "toggle" && <small> {t("question.optional")}</small>}
          </>
        );
        return (
          <div key={field.name} className="field">
            {field.kind === "toggle" ? (
              <label className="check">
                <input
                  type="checkbox"
                  checked={draft[field.name] as boolean}
                  aria-describedby={`${key}-about`}
                  onChange={(event) => set(field.name, event.target.checked)}
                />
                {label}
              </label>
            ) : field.kind === "choices" ? (
              <span id={`${key}-label`}>{label}</span>
            ) : (
              <label htmlFor={key}>{label}</label>
            )}
            {control(field, key, !!found)}
            <small id={`${key}-about`} className={found ? "wrong" : undefined}>
              {found ? t(`question.problem.${found.key}`, { limit: found.limit }) : field.description}
            </small>
          </div>
        );
      })}
      <div className="choices">
        <button type="submit" className="primary">
          {t("question.send")}
        </button>
        <button type="button" onClick={() => onReply(item.id, { action: "decline" })}>
          {t("question.decline")}
        </button>
      </div>
    </form>
  );
}
