// Which view of the deck is open, for every component: other columns jump into a view (e.g. a
// session's "Turn" opens Changes), the deck shows it.

import { useEffect, useState } from "react";

export type ViewId = "activity" | "changes" | "workbench";

/** A project opens in Changes (D14). */
let current: ViewId = "changes";
const listeners = new Set<() => void>();

/** The view open now. */
export const currentView = () => current;

/** Opens a view of the deck. */
export function openView(view: ViewId) {
  current = view;
  listeners.forEach((l) => l());
}

export function useView(): [ViewId, (view: ViewId) => void] {
  const [, redraw] = useState(0);
  useEffect(() => {
    const listener = () => redraw((n) => n + 1);
    listeners.add(listener);
    return () => void listeners.delete(listener);
  }, []);
  return [current, openView];
}
