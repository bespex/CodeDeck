// How quick the window is, measured where it costs (2026-12-04, user: clicks and drawing feel slow):
// the time of every backend call, how often each event arrives, and how long the page's own work
// held it up (the drift of a timer). Cheap enough to run always; read through "Copy diagnostics" or
// `window.perfStats()` in the console.

interface CallStat {
  count: number;
  total: number;
  max: number;
  /** Calls over SLOW_MS */
  slow: number;
}

const SLOW_MS = 50;
const calls = new Map<string, CallStat>();
const events = new Map<string, number>();
const since = Date.now();
/** Moments the page could not react: how many, how long all together, the longest */
const stalls = { count: 0, total: 0, max: 0 };
/**
 * What happened since the last tick of the stall watch (events, drawings, answers): a stall is put
 * down to each of them, so the diagnostics tell what the page was busy with, not only that it was.
 */
const sinceTick = new Set<string>();
/** Stall time per happening: how often it came with a stall, how long those stalls were together */
const blamed = new Map<string, { count: number; total: number }>();

/** Times one backend call, from the window: includes the wait until the page is free to take the answer. */
export function timed<T>(command: string, call: Promise<T>): Promise<T> {
  const start = performance.now();
  const done = () => {
    const ms = performance.now() - start;
    const stat = calls.get(command) ?? { count: 0, total: 0, max: 0, slow: 0 };
    stat.count++;
    stat.total += ms;
    stat.max = Math.max(stat.max, ms);
    if (ms > SLOW_MS) stat.slow++;
    calls.set(command, stat);
    sinceTick.add(`answer ${command}`);
  };
  call.then(done, done);
  return call;
}

const draws = new Map<string, number>();

/**
 * Counts one drawing of a part of the window (the window itself, a column), called in its body. Tells
 * whether an event draws only what it concerns; React's own profiler says nothing in a release build.
 * In the preview React draws twice on purpose (strict mode): there the numbers are doubled.
 */
export function drawn(part: string) {
  draws.set(part, (draws.get(part) ?? 0) + 1);
  sinceTick.add(`draw ${part}`);
}

/** Counts an event from the backend. */
export function counted(event: string) {
  events.set(event, (events.get(event) ?? 0) + 1);
  sinceTick.add(`event ${event}`);
}

/** Watches the page: a timer that fires late tells how long the page was busy (rendering, scripts). */
export function watchStalls() {
  const every = 250;
  let expected = performance.now() + every;
  const tick = () => {
    const now = performance.now();
    const late = now - expected;
    // A hidden window's timers are slowed down by the browser: no stall of ours
    if (late > SLOW_MS && document.visibilityState === "visible") {
      stalls.count++;
      stalls.total += late;
      stalls.max = Math.max(stalls.max, late);
      for (const what of sinceTick) {
        const blame = blamed.get(what) ?? { count: 0, total: 0 };
        blame.count++;
        blame.total += late;
        blamed.set(what, blame);
      }
    }
    sinceTick.clear();
    expected = now + every;
    setTimeout(tick, every);
  };
  setTimeout(tick, every);
  // The user's own doing counts as a happening too: a click that switches the project draws a lot
  window.addEventListener("pointerdown", () => sinceTick.add("input click"), true);
  window.addEventListener("keydown", () => sinceTick.add("input key"), true);
}

/** What was measured, a few lines for the diagnostics. */
export function perfReport(): string[] {
  const minutes = Math.max(1, (Date.now() - since) / 60_000);
  const ms = (n: number) => `${Math.round(n)} ms`;
  const byTotal = [...calls.entries()].sort((a, b) => b[1].total - a[1].total).slice(0, 10);
  const lines = [`Measured for ${Math.round(minutes)} min · UI stalls over ${SLOW_MS} ms: ${stalls.count}, together ${ms(stalls.total)}, longest ${ms(stalls.max)}`];
  lines.push(
    "Backend calls as the window waited for them (most time first): " +
      byTotal.map(([name, s]) => `${name} ${s.count}× ⌀${ms(s.total / s.count)} max ${ms(s.max)}${s.slow ? ` slow ${s.slow}` : ""}`).join(" · "),
  );
  const busy = [...events.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  lines.push("Events per minute: " + busy.map(([name, n]) => `${name} ${(n / minutes).toFixed(1)}`).join(" · "));
  const withStalls = [...blamed.entries()].sort((a, b) => b[1].total - a[1].total).slice(0, 12);
  if (withStalls.length) {
    lines.push("Stalls came with (stall time, most first): " + withStalls.map(([what, b]) => `${what} ${b.count}× ${ms(b.total)}`).join(" · "));
  }
  lines.push("Drawn per minute: " + [...draws.entries()].map(([name, n]) => `${name} ${(n / minutes).toFixed(1)}`).join(" · "));
  return lines;
}

declare global {
  interface Window {
    perfStats?: () => string;
  }
}
window.perfStats = () => perfReport().join("\n");
