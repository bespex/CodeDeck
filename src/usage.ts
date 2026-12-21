// How much of an account's allowance is used (step 2.4). The figures are the tool's, taken as
// stated. What is worked out here is only how they stand: whether, at the pace so far, a limit
// would be used up before it starts over. The rule is the same for the figure in the status bar,
// the popup, Activity and the sessions, so it is here once.

import type { AccountUsage, UsageWindow } from "./backend";
import { t } from "./i18n";

export type Standing = "fine" | "near" | "pace" | "limit";

export interface Limit {
  /** Its group and length: one limit per length within a group of models */
  key: string;
  /** The group of models it is for (`UsageGroup.id`); `null`: the whole account */
  group: string | null;
  /** That group's name as the tool says it, when the account has more than one */
  groupName: string | null;
  /** Nothing of it is used yet, so it has not begun (the tool names no reset) */
  unstarted: boolean;
  /** As the interface says it */
  label: string;
  /** Length of the whole stretch in seconds */
  length: number;
  window: UsageWindow;
  standing: Standing;
  /** How much of the time is over, 0 to 1 */
  elapsed: number;
  /** Seconds until it starts over */
  left: number;
}

/**
 * How a limit stands. "limit" at 100 %. "pace" when what is used so far, spread over the time that is
 * over, would use everything up before the reset, and a good part is gone already (below 60 %
 * an early burst says little). "near" from 90 % whatever the time (user, 2026-11-24: at 99 % the week
 * looked as calm as at 10 %). Else "fine".
 */
function standingOf(used: number, elapsed: number): Standing {
  if (used >= 100) return "limit";
  if (used >= 60 && used / Math.max(elapsed, 0.02) >= 100) return "pace";
  return used >= 90 ? "near" : "fine";
}

/** The name of a limit by its length: five hours, a week, a month (one tool counts 30 days), else
 *  its length. */
function labelOf(minutes: number): string {
  if (minutes === 300) return t("Last 5 hours");
  if (minutes === 7 * 1440) return t("This week");
  if (minutes >= 28 * 1440 && minutes <= 31 * 1440) return t("This month");
  return t("Limit over {span}", { span: span(minutes * 60) });
}

function limit(window: UsageWindow, nowSec: number, usage: AccountUsage): Limit | null {
  const length = window.minutes * 60;
  if (length <= 0) return null;
  const group = window.group ?? null;
  const several = new Set(usage.limits.map((w) => w.group ?? null)).size > 1;
  const groupName = group !== null && several ? (usage.groups?.find((g) => g.id === group)?.name ?? group) : null;
  // A group of models nothing is used of yet: its tool names no reset, it still shows with 0
  if (window.resetsAt === 0 && window.used === 0) {
    return { key: `${group ?? ""}:${window.minutes}`, group, groupName, unstarted: true, label: labelOf(window.minutes), length, window, standing: "fine", elapsed: 0, left: length };
  }
  // A tool drops a limit once it started over; one still in the figures we kept is stale
  if (window.resetsAt <= nowSec) return null;
  const left = window.resetsAt - nowSec;
  const elapsed = Math.min(1, Math.max(0, 1 - left / length));
  return { key: `${group ?? ""}:${window.minutes}`, group, groupName, unstarted: false, label: labelOf(window.minutes), length, window, standing: standingOf(window.used, elapsed), elapsed, left };
}

const words = (text: string) => text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

/**
 * The group of models a model belongs to, when its account has groups: the group that lists a model
 * whose every word is in the model's name or id (`Gemini Neon` for `gemini-4-neon-high`, `Claude
 * Opus 5.5` for `claude-opus-5-5`). `null` when nothing matches or there are no groups.
 */
export function groupOf(usage: AccountUsage | undefined, model: string | null | undefined): string | null {
  if (!model || !usage?.groups?.length) return null;
  const has = new Set(words(model));
  const hit = usage.groups.find((g) => g.models.some((m) => words(m).length > 0 && words(m).every((w) => has.has(w))));
  return hit?.id ?? null;
}

/**
 * The limits of an account that are still current, shortest first. With a `model` whose group is
 * known, only that group's limits (and the account's own): the others do not hold that session back.
 * Without one, or when its group is not known, all of them, as the safe side.
 */
export function limitsOf(usage: AccountUsage | undefined, now: number, model?: string | null): Limit[] {
  if (!usage) return [];
  const sec = Math.floor(now / 1000);
  const group = groupOf(usage, model);
  // Figures kept in the form before 2026-11-29 have no list
  return (usage.limits ?? [])
    .filter((w) => group === null || (w.group ?? null) === null || w.group === group)
    .map((w) => limit(w, sec, usage))
    .filter((l): l is Limit => l !== null)
    .sort((a, b) => a.length - b.length);
}

/** The limits of an account by group of models, in the tool's order of the groups; one entry with
 *  `id: null` for an account without groups. */
export function groupsOf(usage: AccountUsage | undefined, now: number): { id: string | null; name: string | null; limits: Limit[] }[] {
  const all = limitsOf(usage, now);
  const order = (usage?.groups ?? []).map((g) => g.id);
  const ids = [...new Set(all.map((l) => l.group))].sort((a, b) => (a === null ? -1 : b === null ? 1 : order.indexOf(a) - order.indexOf(b)));
  return ids.map((id) => ({ id, name: all.find((l) => l.group === id)?.groupName ?? null, limits: all.filter((l) => l.group === id) }));
}

/** How a limit is named where it stands alone: with its group when the account has several. */
export const limitName = (l: Limit) => (l.groupName ? `${l.groupName} · ${l.label}` : l.label);

const RANK: Record<Standing, number> = { fine: 0, near: 1, pace: 1, limit: 2 };
export const worst = (limits: Limit[]): Standing => limits.reduce<Standing>((w, l) => (RANK[l.standing] > RANK[w] ? l.standing : w), "fine");

/** Colour classes of a standing: bright like the branch when fine, amber, red. */
export const STANDING_TEXT: Record<Standing, string> = { fine: "text-slate-200", near: "text-changed", pace: "text-changed", limit: "text-problem" };
export const STANDING_FILL: Record<Standing, string> = { fine: "bg-ai", near: "bg-changed", pace: "bg-changed", limit: "bg-problem" };

/** `3 h 5 min`, `22 min`, `3 d 1 h`: the time until a reset. */
export function span(seconds: number): string {
  const min = Math.max(1, Math.round(seconds / 60));
  // A zero part says nothing: "4 d", not "4 d 0 h"
  if (min >= 24 * 60) {
    const d = Math.floor(min / 1440);
    const h = Math.floor((min % 1440) / 60);
    return h ? t("{d} d {h} h", { d, h }) : t("{d} d", { d });
  }
  if (min >= 60) return min % 60 ? t("{h} h {m} min", { h: Math.floor(min / 60), m: min % 60 }) : t("{h} h", { h: min / 60 });
  return t("{m} min", { m: min });
}

/** The reset as a clock time, with the weekday when it is not today or tomorrow. */
export function resetAt(resetsAt: number, now: number, locale: string): string {
  const d = new Date(resetsAt * 1000);
  const time = d.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  return resetsAt * 1000 - now < 20 * 3600_000 ? time : `${d.toLocaleDateString(locale, { weekday: "short" })} ${time}`;
}

/** The name of an account: the folder the tool keeps its configuration in, without the path. */

/** The session cannot go on until its account's limit starts over: when that is, else `null`. With
 *  the session's `model`, only the limits of its group of models count. */
export function blockedUntil(usage: AccountUsage[], account: string | null | undefined, now: number, model?: string | null): number | null {
  const found = limitsOf(usage.find((u) => u.account === account), now, model).filter((l) => l.standing === "limit");
  return found.length ? Math.max(...found.map((l) => l.window.resetsAt)) : null;
}

