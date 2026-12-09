// The one frame of a dialog over the window, and the one way Escape closes things: every layer that
// closes on Escape (dialog, panel, popover) takes its place on one stack, and Escape closes only the
// layer on top. Before, each listened to the window on its own, and one Escape closed all of them.

import { useEffect, useRef, type ReactNode } from "react";
import { Overlay } from "./Overlay";

const layers: { close: () => void }[] = [];
let listening = false;

function onKey(e: KeyboardEvent) {
  // A field that handled Escape itself (cancel an edit) keeps it
  if (e.key !== "Escape" || e.defaultPrevented) return;
  const top = layers.at(-1);
  if (!top) return;
  e.preventDefault();
  e.stopPropagation();
  top.close();
}

/** Escape closes this layer while it is the top one; `on` false takes it off the stack. */
export function useEscape(onClose: () => void, on = true) {
  const latest = useRef(onClose);
  latest.current = onClose;
  useEffect(() => {
    if (!on) return;
    const layer = { close: () => latest.current() };
    layers.push(layer);
    if (!listening) {
      window.addEventListener("keydown", onKey);
      listening = true;
    }
    return () => {
      const at = layers.indexOf(layer);
      if (at >= 0) layers.splice(at, 1);
    };
  }, [on]);
}

/**
 * A dialog over the dimmed window: a click beside it or Escape closes it (`onClose`). `className` gives
 * its width and inner layout; clicks inside do not reach what the dialog was opened from.
 */
export function DialogFrame(props: { label: string; onClose: () => void; className: string; children: ReactNode }) {
  useEscape(props.onClose);
  return (
    <Overlay>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3 sm:p-6"
        onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
      >
        <div role="dialog" aria-modal="true" aria-label={props.label} className={`surface-overlay flex max-w-full flex-col rounded-xl text-[13px] text-slate-300 ${props.className}`}>
          {props.children}
        </div>
      </div>
    </Overlay>
  );
}
