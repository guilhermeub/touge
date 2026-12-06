import { useTranslation } from "react-i18next";
import { nearlyFull, price, tokens, type Usage } from "../usage";

/** In the status bar: how much of the agent's context the task takes, and what its session has cost. */
export default function UsageStatus({ usage }: { usage: Usage }) {
  const { t, i18n } = useTranslation();
  const full = nearlyFull(usage);
  const count = (number: number) => tokens(number, i18n.language);
  return (
    <>
      <span className={full ? "warning" : undefined} title={t(full ? "usage.nearlyFull" : "usage.context")}>
        {t("usage.of", { used: count(usage.used), size: count(usage.size) })}
      </span>
      {usage.cost && <span title={t("usage.cost")}>{price(usage.cost, i18n.language)}</span>}
    </>
  );
}
