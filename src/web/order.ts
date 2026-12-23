// Which project comes first in the list of sessions, and which one is marked as active.
import type { WebSession } from "./api";

const RECENT = 60 * 60_000;

/** When it last worked, for sorting: now while it works or asks, 0 if it never did. */
const workedAt = (s: WebSession, now: number) => (s.state === "idle" ? (s.worked ?? 0) : now);

/** The projects' folders, the one that worked last first. Those at work now are equal and stay in the
 *  order of their names: by their last sign of life they would swap places under the finger. */
export function projectOrder(list: WebSession[], now = Date.now()): string[] {
  const last = new Map<string, { name: string; at: number }>();
  for (const s of list) {
    const at = Math.max(workedAt(s, now), last.get(s.project.path)?.at ?? 0);
    last.set(s.project.path, { name: s.project.name, at });
  }
  return [...last]
    .sort(([p, a], [q, b]) => b.at - a.at || a.name.localeCompare(b.name) || p.localeCompare(q))
    .map(([path]) => path);
}

/** The projects that worked within the last hour, work now, or ask. */
export function activeProjects(list: WebSession[], now = Date.now()): Set<string> {
  return new Set(list.filter((s) => now - workedAt(s, now) < RECENT).map((s) => s.project.path));
}
