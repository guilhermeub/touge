import type { Mode, Setting, SettingValue, SlashCommand, TaskEvent } from "./backend";

/** What a task's agent offers in its session. */
export interface Offers {
  commands: SlashCommand[];
  modes: Mode[];
  /** The mode that the agent is in. */
  current: string;
  /** Whether the agent runs and said its modes, so that one of them can be asked of it now. */
  live: boolean;
  /** What else the running agent lets the user choose, such as its model. Empty until it says. */
  settings: Setting[];
  /** Whether a message may carry images. Absent until the agent says. */
  images?: boolean;
}

export const NOTHING: Offers = { commands: [], modes: [], current: "", live: false, settings: [] };

function add(offers: Offers, event: TaskEvent): Offers {
  switch (event.type) {
    case "commands":
      return { ...offers, commands: event.commands };
    case "modes":
      return { ...offers, modes: event.modes, current: event.current, live: event.modes.length > 0 };
    case "settings":
      return { ...offers, settings: event.settings };
    case "accepts":
      return { ...offers, images: event.images };
    // The agent is gone, and what it offered with it.
    case "stopped":
    case "interrupted":
      return NOTHING;
    default:
      return offers;
  }
}

/** What the agent offers after `events`. */
export const addOffers = (offers: Offers, events: TaskEvent[]) => events.reduce(add, offers);

type Remembered = Pick<Offers, "commands" | "modes" | "settings" | "images">;

const key = (agent: string | null | undefined) => `touge.offers.${agent ?? "default"}`;

/**
 * What an agent of this kind offered the last time that one ran. An agent says its commands, its modes, its
 * settings and whether it takes images only once its session starts, so this is what a new task, and a task
 * whose agent is not running, can show.
 */
export function remembered(agent: string | null | undefined): Remembered {
  try {
    const saved = JSON.parse(localStorage.getItem(key(agent)) ?? "null") as Partial<Remembered> | null;
    return {
      commands: saved?.commands ?? [],
      modes: saved?.modes ?? [],
      settings: saved?.settings ?? [],
      images: saved?.images,
    };
  } catch {
    return { commands: [], modes: [], settings: [] };
  }
}

/** Keeps what a running agent offers for the next task of its kind. */
export function remember(agent: string | null | undefined, offers: Offers) {
  const old = remembered(agent);
  const next: Remembered = {
    commands: offers.commands.length > 0 ? offers.commands : old.commands,
    modes: offers.live ? offers.modes : old.modes,
    settings: offers.settings.length > 0 ? offers.settings : old.settings,
    images: offers.images ?? old.images,
  };
  localStorage.setItem(key(agent), JSON.stringify(next));
}

/** What the message field shows: what the running agent offers, or else what one of its kind last did. */
export function shown(agent: string | null | undefined, offers: Offers) {
  const old = remembered(agent);
  return {
    commands: offers.commands.length > 0 ? offers.commands : old.commands,
    modes: offers.live ? offers.modes : old.modes,
    /** Set while the agent runs. */
    current: offers.live ? offers.current : undefined,
    settings: offers.settings.length > 0 ? offers.settings : old.settings,
    /** Whether the settings are the running agent's, so that one of them can be changed now. */
    set: offers.settings.length > 0,
    /** Whether a message may carry images. Absent when no agent of this kind has said yet. */
    images: offers.images ?? old.images,
  };
}

/** A setting's values as the agent groups them, in its order. Values with no group come under no name. */
export function grouped(values: SettingValue[]) {
  const groups: { name?: string; values: SettingValue[] }[] = [];
  for (const value of values) {
    const last = groups.at(-1);
    if (last && last.name === value.group) last.values.push(value);
    else groups.push({ name: value.group, values: [value] });
  }
  return groups;
}
