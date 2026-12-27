// Which view of the deck is open, for every component: other columns jump into a view (e.g. a
// session's "Turn" opens Changes), the deck shows it.

import { store } from "./store";

export type ViewId = "conversation" | "activity" | "changes" | "workbench";

/** A project opens in Changes (D14). */
const view = store<ViewId>("changes");

/** The view open now. */
export const currentView = view.get;

/** Opens a view of the deck. */
export const openView = (next: ViewId) => view.set(next);

export const useView = (): [ViewId, (view: ViewId) => void] => [view.use(), openView];

// When a view was asked for from outside (the overview): a project's own rule which one it opens in keeps out then
let asked = -Infinity;
export const viewAsked = () => void (asked = Date.now());
export const viewAskedWithin = (ms: number) => Date.now() - asked < ms;

// The overview lies over the window: what the deck shows is not being looked at, so nothing counts as read
const covered = store(false);
export const setCovered = (on: boolean) => covered.set(on);
export const useCovered = () => covered.use();
