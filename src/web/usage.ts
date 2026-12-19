// How an account's limits stand, for the web view: the same rule as `src/usage.ts` in the windows
// (that one speaks the windows' language and reads their backend types), kept in step by hand.
import { t } from "./i18n";

export type Standing = "fine" | "near" | "pace" | "limit";

export interface UsageWindow {
  minutes: number;
  used: number;
  /** Unix seconds */
  resetsAt: number;
}

export interface AccountUsage {
  account: string;
  limits: UsageWindow[];
  /** Unix milliseconds: when the tool last stated them */
  seen: number;
}

export interface Limit {
  label: string;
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

/** The limits still current, shortest first. */
export function limitsOf(usage: AccountUsage | null | undefined, now: number): Limit[] {
  const sec = Math.floor(now / 1000);
  return (usage?.limits ?? [])
    .filter((w) => w.resetsAt > sec && w.minutes > 0)
    .map((w) => {
      const length = w.minutes * 60;
      const left = w.resetsAt - sec;
      const elapsed = Math.min(1, Math.max(0, 1 - left / length));
      return { label: labelOf(w.minutes), window: w, standing: standingOf(w.used, elapsed), elapsed, left, length };
    })
    .sort((a, b) => a.length - b.length);
}

const RANK: Record<Standing, number> = { fine: 0, near: 1, pace: 1, limit: 2 };
export const worst = (limits: Limit[]): Standing => limits.reduce<Standing>((w, l) => (RANK[l.standing] > RANK[w] ? l.standing : w), "fine");

/** When the account's limit starts over, if it is used up now (Unix seconds); else `null`. As `blockedUntil` in src/usage.ts. */
export function blockedUntil(usage: AccountUsage | null | undefined, now: number): number | null {
  const found = limitsOf(usage, now).filter((l) => l.standing === "limit");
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
