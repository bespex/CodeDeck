import type { ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * A dialog over the whole window, drawn outside whatever opened it: a card keeps its own tooltip
 * and layout, and a dialog drawn inside it took them on (practice test 2026-11-29). React's events
 * still reach the card through the portal; the dialogs stop them there.
 */
export function Overlay({ children }: { children: ReactNode }) {
  return createPortal(children, document.body);
}
