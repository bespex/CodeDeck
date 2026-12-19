// Search in the conversation (Ctrl+F): a bar under the head, the matches marked where they stand in
// the flow, one after the other with Enter. Marked with the CSS Custom Highlight API, so the turns and
// their Markdown render as always; earlier turns with a match unfold while one searches (`Turns`).

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { ChevronDown, ChevronUp, Search, X } from "lucide-react";
import { t } from "../../../i18n";
import type { Turn } from "../../../talkModel";
import { answerOf } from "../../../talkModel";

/** What is searched and which match is the current one. */
export interface Find {
  query: string;
  index: number;
  /** Changes when Ctrl+F is pressed again: the field takes the focus and selects its text */
  focus: number;
}

/** Whether a turn holds the query in what the search looks at: prompt, interjections, answer. From the
 *  model, not the page: a folded turn shows little of it, it unfolds when this says so. */
export function turnHas(turn: Turn, needle: string): boolean {
  if (!needle) return false;
  const all = [turn.prompt, ...turn.interjected.map((i) => i.text), turn.writing || answerOf(turn) || ""];
  return all.some((s) => s?.toLowerCase().includes(needle));
}

const ALL = "cd-find";
const CURRENT = "cd-find-current";

// Not in every webview: without it the current match is still selected and scrolled to
const highlights = (globalThis as { CSS?: { highlights?: Map<string, unknown> } }).CSS?.highlights;
const Highlight = (globalThis as { Highlight?: new (...r: Range[]) => unknown }).Highlight;

/**
 * Marks the matches of `needle` in the text under `[data-find]` in `box`, the `index`th as the current
 * one, and brings that one into view. `version` is what the page is drawn from: the matches are found
 * again when it changes. Gives how many there are and the turn of the current one.
 */
export function useFindMarks(box: RefObject<HTMLElement | null>, needle: string, index: number, version: unknown): { count: number; turn: number | null } {
  const [ranges, setRanges] = useState<Range[]>([]);
  useLayoutEffect(() => {
    const el = box.current;
    const found: Range[] = [];
    if (el && needle) {
      for (const area of el.querySelectorAll("[data-find]")) {
        const walker = document.createTreeWalker(area, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const text = (node.nodeValue ?? "").toLowerCase();
          for (let at = text.indexOf(needle); at >= 0; at = text.indexOf(needle, at + needle.length)) {
            const r = document.createRange();
            r.setStart(node, at);
            r.setEnd(node, at + needle.length);
            found.push(r);
          }
        }
      }
    }
    setRanges(found);
    if (highlights && Highlight) highlights.set(ALL, new Highlight(...found));
  }, [needle, version]);
  useEffect(
    () => () => {
      highlights?.delete(ALL);
      highlights?.delete(CURRENT);
    },
    [],
  );
  const current = ranges.length ? ranges[((index % ranges.length) + ranges.length) % ranges.length] : null;
  // Into view only when one moves to another match or searches anew, not with every word that streams in
  const shown = useRef<Range | null>(null);
  useLayoutEffect(() => {
    if (highlights && Highlight) {
      if (current) highlights.set(CURRENT, new Highlight(current));
      else highlights.delete(CURRENT);
    }
    const el = box.current;
    if (!current || !el) return;
    const same = shown.current && shown.current.startContainer === current.startContainer && shown.current.startOffset === current.startOffset;
    shown.current = current;
    if (same) return;
    const r = current.getBoundingClientRect();
    const b = el.getBoundingClientRect();
    if (r.top < b.top + 40 || r.bottom > b.bottom - 40) el.scrollTop += r.top - b.top - el.clientHeight / 3;
  }, [current]);
  const turn = current ? Number((current.startContainer.parentElement?.closest("[data-turn]") as HTMLElement | null)?.dataset.turn ?? NaN) : NaN;
  return { count: ranges.length, turn: Number.isNaN(turn) ? null : turn };
}

/** The bar under the head: the field, where one stands, up and down, close. */
export function FindBar({ find, count, turn, onChange, onClose }: { find: Find; count: number; turn: number | null; onChange: (f: Find) => void; onClose: () => void }) {
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, [find.focus]);
  const go = (by: number) => count && onChange({ ...find, index: (((find.index + by) % count) + count) % count });
  const where = !find.query.trim() ? "" : count === 0 ? t("No match") : t("{n} of {count}", { n: (find.index % count) + 1, count });
  return (
    // Three parts: the field on the left, where one stands in the middle with the buttons to go on before
    // it, close on the right (user, 2026-12-19); the middle stays in the middle whatever the sides hold
    <div role="search" className="grid h-9 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-3 border-b border-line bg-panel px-4 text-[12px] text-slate-400">
      <span className="flex min-w-0 items-center gap-2">
        <Search className="size-3.5 shrink-0 text-slate-500" />
        <input
          ref={field}
          value={find.query}
          onChange={(e) => onChange({ ...find, query: e.target.value, index: 0 })}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === "F3") {
              e.preventDefault();
              go(e.shiftKey ? -1 : 1);
            } else if (e.key === "Escape") {
              // Closes the bar and counts toward nothing else (Esc twice stops the turn)
              e.preventDefault();
              e.stopPropagation();
              onClose();
            }
          }}
          placeholder={t("Search prompts and answers …")}
          spellCheck={false}
          aria-label={t("Search in the conversation")}
          className="h-7 w-0 min-w-0 flex-1 bg-transparent text-[13px] text-slate-100 outline-none placeholder:text-slate-600"
        />
      </span>
      <span className="flex items-center gap-1.5">
        <button type="button" disabled={!count} onClick={() => go(-1)} title={t("Previous match · Shift+Enter")} className="grid size-6 place-items-center rounded hover:bg-raised hover:text-slate-100 disabled:opacity-40">
          <ChevronUp className="size-3.5" />
        </button>
        <button type="button" disabled={!count} onClick={() => go(1)} title={t("Next match · Enter")} className="grid size-6 place-items-center rounded hover:bg-raised hover:text-slate-100 disabled:opacity-40">
          <ChevronDown className="size-3.5" />
        </button>
        {/* In the accent colour: where one stands is what one looks for (user, 2026-12-19) */}
        {where && (
          <span className={`ml-1 shrink-0 tabular-nums ${count === 0 ? "text-problem" : ""}`}>
            <span className={count > 0 ? "rounded bg-ai/15 px-1.5 py-0.5 font-semibold text-ai" : ""}>{where}</span>
            {count > 0 && turn !== null && <span className="ml-1.5 text-slate-300">{t("in turn {n}", { n: turn + 1 })}</span>}
          </span>
        )}
      </span>
      <button type="button" onClick={onClose} title={t("Close the search · Esc")} className="grid size-6 shrink-0 place-items-center justify-self-end rounded hover:bg-raised hover:text-slate-100">
        <X className="size-3.5" />
      </button>
    </div>
  );
}
