import type { Cost, TaskEvent } from "./backend";

/** How much of the agent's context a task's conversation takes, and what its session has cost. */
export interface Usage {
  /** Tokens in the context now. */
  used: number;
  /** Tokens that the context holds. */
  size: number;
  cost?: Cost;
}

/** The last usage that the agent said in `events`, or `usage` when they say none. */
export function addUsage(usage: Usage | undefined, events: TaskEvent[]): Usage | undefined {
  for (const event of events) {
    if (event.type === "usage") usage = { used: event.used, size: event.size, cost: event.cost };
  }
  return usage;
}

/** From this share of the context on, the user should know that it is ending. */
const NEARLY = 0.8;

/** Whether the context is nearly full. A context of no size says nothing. */
export const nearlyFull = ({ used, size }: Usage) => size > 0 && used / size >= NEARLY;

/** A count of tokens in few characters: 950, 53k, 1.2M. */
export function tokens(count: number, locale: string) {
  return new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: count < 1_000_000 ? 0 : 1 }).format(
    count,
  );
}

/** A cost in its unit: money when the unit is a currency's code, and the amount before the unit's name otherwise. */
export function price({ amount, currency }: Cost, locale: string) {
  if (/^[A-Za-z]{3}$/.test(currency)) {
    try {
      return new Intl.NumberFormat(locale, { style: "currency", currency: currency.toUpperCase() }).format(amount);
    } catch {
      // Not a code that this system knows: shown as any other unit.
    }
  }
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(amount)} ${currency}`;
}
