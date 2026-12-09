// What goes wrong without anybody listening: a drawing error in one part of the window, and an action
// whose failure nobody catches (pin, rename, …). Both are said where they happen, nothing goes blank.

import { Component, useEffect, useState, type ReactNode } from "react";
import { RotateCcw, TriangleAlert, X } from "lucide-react";
import { t } from "../i18n";

const textOf = (e: unknown) => (e instanceof Error ? e.message : typeof e === "string" ? e : JSON.stringify(e)) || String(e);

/**
 * Keeps an error in drawing one part (a column of the window) to that part: it shows what happened
 * and can try again, the rest of the window goes on. Without it one unexpected value emptied the whole
 * window of a program meant to run all day. `again` (the project, say) starts it afresh when it changes.
 */
export class Boundary extends Component<{ name: string; again?: unknown; children: ReactNode }, { error: unknown; again: unknown }> {
  state = { error: null as unknown, again: this.props.again };

  static getDerivedStateFromError(error: unknown) {
    return { error: error ?? new Error("unknown") };
  }

  static getDerivedStateFromProps(props: { again?: unknown }, state: { error: unknown; again: unknown }) {
    return props.again !== state.again ? { error: null, again: props.again } : null;
  }

  componentDidCatch(error: unknown, info: { componentStack?: string | null }) {
    console.error(`codedeck: ${this.props.name} could not be drawn`, error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    const message = textOf(this.state.error);
    return (
      <div role="alert" className="selectable flex min-h-0 min-w-0 flex-col items-start gap-2 overflow-auto p-4 text-[12px] text-slate-300">
        <p className="flex items-center gap-2 font-medium text-problem">
          <TriangleAlert className="size-4 shrink-0" />
          {t("This part could not be shown: {part}", { part: this.props.name })}
        </p>
        <p className="font-mono text-[11px] break-all text-slate-400">{message}</p>
        <div className="flex gap-2">
          <button type="button" onClick={() => this.setState({ error: null })} className="flex items-center gap-1.5 rounded border border-line px-2 py-1 hover:bg-raised">
            <RotateCcw className="size-3.5" />
            {t("Try again")}
          </button>
          <button type="button" onClick={() => void navigator.clipboard.writeText(`${this.props.name}: ${message}`).catch(() => {})} className="rounded border border-line px-2 py-1 hover:bg-raised">
            {t("Copy")}
          </button>
        </div>
      </div>
    );
  }
}

interface Failure {
  id: number;
  text: string;
}

/** How long a failure stays in sight; closing it is quicker. */
const SHOWN_MS = 10_000;

/**
 * Failures nobody caught: a promise that was let go with `void` and failed, or an error thrown in a
 * handler. Said in a small note at the bottom for a few seconds; the same text again only counts once.
 */
export function Failures() {
  const [list, setList] = useState<Failure[]>([]);
  useEffect(() => {
    let next = 0;
    const add = (e: unknown) => {
      const text = textOf(e);
      // The browser's own noise when a resize settles: no failure of CodeDeck
      if (text.includes("ResizeObserver loop")) return;
      const id = ++next;
      setList((old) => (old.some((f) => f.text === text) ? old : [...old.slice(-2), { id, text }]));
      setTimeout(() => setList((old) => old.filter((f) => f.id !== id)), SHOWN_MS);
    };
    const rejected = (e: PromiseRejectionEvent) => add(e.reason);
    const thrown = (e: ErrorEvent) => add(e.error ?? e.message);
    window.addEventListener("unhandledrejection", rejected);
    window.addEventListener("error", thrown);
    return () => {
      window.removeEventListener("unhandledrejection", rejected);
      window.removeEventListener("error", thrown);
    };
  }, []);
  if (list.length === 0) return null;
  return (
    <div className="pointer-events-none fixed bottom-10 left-1/2 z-[100] flex w-[min(520px,calc(100vw-24px))] -translate-x-1/2 flex-col gap-1.5">
      {list.map((f) => (
        <div key={f.id} role="alert" className="selectable pointer-events-auto flex items-start gap-2 rounded-md border border-problem/50 bg-panel px-3 py-1.5 text-[12px] text-slate-200 shadow-lg">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-problem" />
          <span className="min-w-0 flex-1 break-words">{t("That did not work: {error}", { error: f.text })}</span>
          <button type="button" aria-label={t("Close")} onClick={() => setList((old) => old.filter((x) => x.id !== f.id))} className="shrink-0 rounded p-0.5 text-slate-400 hover:bg-raised hover:text-slate-100">
            <X className="size-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
