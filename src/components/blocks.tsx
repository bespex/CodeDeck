// What the deck views share (docs/KONZEPT.md 4.7). The ground rule is "one card, one question": a view is
// cards (`Zone` in views/zones.tsx), each answering one question of its tab. Here: the toolbar on top of a
// view, rows with lines only between them, and remembering what is folded or shown in full.

import { createContext, useContext, useState, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { plural, t } from "../i18n";

/** Set by a card (`Zone`): rows inside it take the card as their edge. */
export const CardContext = createContext(false);

export function Toolbar({ children }: { children: ReactNode }) {
  return (
    <div className="sticky top-0 z-10 flex min-h-9 shrink-0 items-center gap-2 border-b border-line bg-panel px-4 py-1 text-[12px] text-slate-400">
      {children}
    </div>
  );
}

/**
 * Whether a section is open, kept for this machine once chosen; until then `auto` decides (e.g.
 * closed while it holds a long list).
 */
export function useFold(key: string, auto: boolean): { open: boolean; toggle: () => void } {
  const storeKey = `codedeck.fold.${key}`;
  const [chosen, setChosen] = useState<boolean | null>(() => {
    const v = localStorage.getItem(storeKey);
    return v === null ? null : v === "1";
  });
  const open = chosen ?? auto;
  return {
    open,
    toggle: () => {
      localStorage.setItem(storeKey, open ? "0" : "1");
      setChosen(!open);
    },
  };
}

/** How many entries of a long list show before "Show all". */
const SHOWN = 8;

/** A long list shows its first entries; this opens the rest, and closes them again. */
export function useShowAll<T>(items: T[], shown = SHOWN): { items: T[]; more: ReactNode } {
  const [all, setAll] = useState(false);
  const hidden = items.length - shown;
  if (hidden <= 1) return { items, more: null };
  return {
    items: all ? items : items.slice(0, shown),
    more: (
      <button type="button" onClick={() => setAll(!all)} className="mt-1 px-1 text-[12px] text-slate-500 hover:text-slate-200">
        {all ? t("Show fewer") : t("Show all {count}", { count: plural(items.length, "item") })}
      </button>
    ),
  };
}

export function Rows({ children }: { children: ReactNode }) {
  // In a card the card is the edge: lines only between the rows
  const inCard = useContext(CardContext);
  return <ul className={`divide-y divide-line/50 ${inCard ? "" : "border-y border-line/70"}`}>{children}</ul>;
}

/** A thing to do in a side panel or a list of actions: framed, with its sign, so that it looks like what it
 *  is (user, 2026-12-17: plain text links there were not seen as buttons). */
export function FramedAction({ icon: Icon, label, onClick }: { icon: LucideIcon; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-2 rounded-md border border-line bg-raised/40 px-2.5 py-1.5 text-left text-slate-200 hover:border-ai/60 hover:bg-raised hover:text-slate-50"
    >
      <Icon className="size-3.5 shrink-0 text-ai" />
      <span className="min-w-0 truncate">{label}</span>
    </button>
  );
}
