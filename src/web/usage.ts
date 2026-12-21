// How an account's limits stand, for the web view: the same rule as `src/usage.ts` in the windows
// (that one speaks the windows' language and reads their backend types), kept in step by hand.
import { t } from "./i18n";

export type Standing = "fine" | "near" | "pace" | "limit";

export interface UsageWindow {
  minutes: number;
  used: number;
  /** Unix seconds; 0 when nothing of it is used yet */
  resetsAt: number;
  /** Its group of models; missing: the whole account's */
  group?: string | null;
}

export interface AccountUsage {
  account: string;
  limits: UsageWindow[];
  groups?: { id: string; name: string; models: string[] }[];
  /** Unix milliseconds: when the tool last stated them */
  seen: number;
}

export interface Limit {
  /** Its group and length */
  key: string;
  label: string;
  /** Its group of models' name, when the account has several */
  groupName: string | null;
  /** Nothing of it is used yet: no reset */
  unstarted: boolean;
  window: UsageWindow;
  standing: Standing;
  /** How much of the time is over, 0 to 1 */
  elapsed: number;
  /** Seconds until it starts over */
  left: number;
}

/** As `standingOf` in src/usage.ts: "near" from 90 %, "pace" when it would not last, "limit" at 100 %. */
function standingOf(used: number, elapsed: number): Standing {
  if (used >= 100) return "limit";
  if (used >= 60 && used / Math.max(elapsed, 0.02) >= 100) return "pace";
  return used >= 90 ? "near" : "fine";
}

function labelOf(minutes: number): string {
  if (minutes === 300) return t("Last 5 hours");
  if (minutes === 7 * 1440) return t("This week");
  if (minutes >= 28 * 1440 && minutes <= 31 * 1440) return t("This month");
  return t("Limit over {span}", { span: span(minutes * 60) });
}

const words = (text: string) => text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

/** As `groupOf` in src/usage.ts: the group listing a model whose every word is in `model`. */
function groupOf(usage: AccountUsage, model: string | null | undefined): string | null {
  if (!model || !usage.groups?.length) return null;
  const has = new Set(words(model));
  return usage.groups.find((g) => g.models.some((m) => words(m).length > 0 && words(m).every((w) => has.has(w))))?.id ?? null;
}

/** The limits still current, shortest first; with a `model` of a known group only that group's. As `limitsOf` in src/usage.ts. */
export function limitsOf(usage: AccountUsage | null | undefined, now: number, model?: string | null): Limit[] {
  if (!usage) return [];
  const sec = Math.floor(now / 1000);
  const group = groupOf(usage, model);
  const several = new Set(usage.limits.map((w) => w.group ?? null)).size > 1;
  return (usage.limits ?? [])
    .filter((w) => group === null || (w.group ?? null) === null || w.group === group)
    .filter((w) => w.minutes > 0 && (w.resetsAt > sec || (w.resetsAt === 0 && w.used === 0)))
    .map((w) => {
      const length = w.minutes * 60;
      const unstarted = w.resetsAt === 0;
      const left = unstarted ? length : w.resetsAt - sec;
      const elapsed = Math.min(1, Math.max(0, 1 - left / length));
      const groupName = w.group && several ? (usage.groups?.find((g) => g.id === w.group)?.name ?? w.group) : null;
      return { key: `${w.group ?? ""}:${w.minutes}`, label: labelOf(w.minutes), groupName, unstarted, window: w, standing: unstarted ? ("fine" as const) : standingOf(w.used, elapsed), elapsed, left, length };
    })
    .sort((a, b) => a.length - b.length);
}

const RANK: Record<Standing, number> = { fine: 0, near: 1, pace: 1, limit: 2 };
export const worst = (limits: Limit[]): Standing => limits.reduce<Standing>((w, l) => (RANK[l.standing] > RANK[w] ? l.standing : w), "fine");

/** When the account's limit starts over, if it is used up now (Unix seconds); else `null`. As `blockedUntil` in src/usage.ts. */
export function blockedUntil(usage: AccountUsage | null | undefined, now: number, model?: string | null): number | null {
  const found = limitsOf(usage, now, model).filter((l) => l.standing === "limit");
  return found.length ? Math.max(...found.map((l) => l.window.resetsAt)) : null;
}

/** `3 h 5 min`, `22 min`, `3 d 1 h`. */
export function span(seconds: number): string {
  const min = Math.max(1, Math.round(seconds / 60));
  if (min >= 24 * 60) {
    const d = Math.floor(min / 1440);
    const h = Math.floor((min % 1440) / 60);
    return h ? t("{d} d {h} h", { d, h }) : t("{d} d", { d });
  }
  if (min >= 60) return min % 60 ? t("{h} h {m} min", { h: Math.floor(min / 60), m: min % 60 }) : t("{h} h", { h: min / 60 });
  return t("{m} min", { m: min });
}

/** The reset as a clock time, with the weekday when it is not within the next 20 hours. */
export function resetAt(resetsAt: number, now: number, locale: string): string {
  const d = new Date(resetsAt * 1000);
  const time = d.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  return resetsAt * 1000 - now < 20 * 3600_000 ? time : `${d.toLocaleDateString(locale, { weekday: "short" })} ${time}`;
}
