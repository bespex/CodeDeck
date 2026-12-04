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

/** Times one backend call. */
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
  };
  call.then(done, done);
  return call;
}

/** Counts an event from the backend. */
export function counted(event: string) {
  events.set(event, (events.get(event) ?? 0) + 1);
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
    }
    expected = now + every;
    setTimeout(tick, every);
  };
  setTimeout(tick, every);
}

/** What was measured, a few lines for the diagnostics. */
export function perfReport(): string[] {
  const minutes = Math.max(1, (Date.now() - since) / 60_000);
  const ms = (n: number) => `${Math.round(n)} ms`;
  const byTotal = [...calls.entries()].sort((a, b) => b[1].total - a[1].total).slice(0, 10);
  const lines = [`Measured for ${Math.round(minutes)} min · UI stalls over ${SLOW_MS} ms: ${stalls.count}, together ${ms(stalls.total)}, longest ${ms(stalls.max)}`];
  lines.push(
    "Backend calls (most time first): " +
      byTotal.map(([name, s]) => `${name} ${s.count}× ⌀${ms(s.total / s.count)} max ${ms(s.max)}${s.slow ? ` slow ${s.slow}` : ""}`).join(" · "),
  );
  const busy = [...events.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  lines.push("Events per minute: " + busy.map(([name, n]) => `${name} ${(n / minutes).toFixed(1)}`).join(" · "));
  return lines;
}

declare global {
  interface Window {
    perfStats?: () => string;
  }
}
window.perfStats = () => perfReport().join("\n");
