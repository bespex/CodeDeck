// What a session is doing, everywhere with the same sign, colour and word (user, 2026-12-27): on its card in the
// project, at the Conversation tab, in the overview and over the overview's lanes. Told apart in one place, so
// that the views cannot drift from each other again.

import { CircleAlert, CircleCheckBig, Coffee, Hammer, Hand, type LucideIcon } from "lucide-react";
import type { Session } from "../backend";
import { needsYou, waitsForYou } from "../attention";
import { t } from "../i18n";
import { placeOf, type Place } from "../overviewModel";

/** `done`: its turn is over and not read yet; `read`: read, and over for less than an hour; `quiet`: neither works
 *  nor finished lately; `background`: its turn is over, but something it started runs on and wakes it; `cutOff`: a limit ended its turn, there is work left. */
export type SessionState = "asks" | "done" | "read" | "working" | "background" | "quiet" | "cutOff";

/** When its last turn ended, or null. */
export const finishedAt = (s: Session) => s.turnDone ?? (s.cutOff ? s.last : null);

/** It goes on by itself once what it left running in the background ends (user, 2026-12-28: "finished" called too early). */
export const goesOn = (s: Session) => s.status === "idle" && !!s.goesOn;

/** What it left running, a line each. */
export const runsOn = (s: Session) => (s.background ?? []).map((b) => b.text || b.kind).join("\n");

/** The lane it belongs in. */
export const placeAt = (s: Session, now: number): Place => placeOf({ asks: needsYou(s) === "asks", waits: waitsForYou(s, now), working: s.status === "working" || goesOn(s), finished: finishedAt(s) }, now);

export function stateOf(s: Session, now: number): SessionState {
  const place = placeAt(s, now);
  if (place === "asks") return place;
  if (goesOn(s)) return "background";
  if (place === "working") return place;
  if (s.cutOff) return "cutOff";
  if (place === "done") return waitsForYou(s, now) ? "done" : "read";
  return "quiet";
}

/** `moves`: its movement (index.css); `text`: its colour as text, `color` the same for a surface. */
const LOOKS: Record<SessionState, { icon: LucideIcon; color: string; text: string; moves?: string }> = {
  asks: { icon: Hand, color: "var(--color-changed)", text: "text-changed", moves: "sign-waves" },
  done: { icon: CircleCheckBig, color: "var(--color-added)", text: "text-added", moves: "sign-pulses" },
  read: { icon: CircleCheckBig, color: "var(--color-slate-500)", text: "text-slate-500" },
  working: { icon: Hammer, color: "var(--color-ai)", text: "text-ai", moves: "sign-hammers" },
  // The same hammer, at rest: it is not at it itself right now
  background: { icon: Hammer, color: "var(--color-ai)", text: "text-ai" },
  quiet: { icon: Coffee, color: "var(--color-slate-500)", text: "text-slate-500" },
  cutOff: { icon: CircleAlert, color: "var(--color-changed)", text: "text-changed" },
};
export const lookOf = (state: SessionState) => LOOKS[state];

export function stateWord(state: SessionState): string {
  if (state === "asks") return t("asks");
  if (state === "working") return t("working");
  if (state === "background") return t("still running");
  if (state === "cutOff") return t("cut off");
  return state === "quiet" ? t("quiet") : t("finished");
}

/** Its sign. By itself only the hammer moves: several waving hands in a list would be restless, so the others move
 *  only where one stands for many (`moving`). */
export function StateSign({ state, moving = state === "working", className = "size-3.5" }: { state: SessionState; moving?: boolean; className?: string }) {
  const { icon: Icon, text, moves } = LOOKS[state];
  return <Icon aria-hidden className={`shrink-0 ${text} ${moving ? (moves ?? "") : ""} ${className}`} />;
}
