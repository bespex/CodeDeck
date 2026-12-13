// Dragging entries of a list into another order, as the project management and the project bar do it: a press
// becomes a drag only after a few pixels, so a click stays a click, and letting go does not click.

/** How far the pointer moves before a press becomes dragging, in pixels. */
const DRAG_FROM = 5;

/** Where a dragged entry would land: just before or after this one. */
export interface DropAt {
  path: string;
  line: "before" | "after";
}

/** The list with `from` moved to just before or after `to`; `null` when nothing would change. */
export function moved(paths: string[], from: string, to: string, line: "before" | "after"): string[] | null {
  if (from === to) return null;
  const rest = paths.filter((p) => p !== from);
  const at = rest.indexOf(to) + (line === "after" ? 1 : 0);
  const next = [...rest.slice(0, at), from, ...rest.slice(at)];
  return next.join("\n") === paths.join("\n") ? null : next;
}

/**
 * The place nearest the pointer among `rows` (each with `data-project`): before the first one whose middle is
 * below it, else after the last. By the middles, not by the row under the pointer: rows have gaps between them,
 * and in a gap there is none.
 */
export function dropAt(rows: HTMLElement[], y: number): DropAt | null {
  if (rows.length === 0) return null;
  const next = rows.find((r) => {
    const b = r.getBoundingClientRect();
    return y < b.top + b.height / 2;
  });
  return next ? { path: next.dataset.project!, line: "before" } : { path: rows[rows.length - 1].dataset.project!, line: "after" };
}

/** Follows a press at `x0`, `y0`: `move` once it is a drag, `end` in any case, with whether it was one. */
export function followDrag(x0: number, y0: number, move: (e: PointerEvent) => void, end: (dragged: boolean) => void) {
  let active = false;
  const onMove = (e: PointerEvent) => {
    if (!active) {
      if (Math.hypot(e.clientX - x0, e.clientY - y0) < DRAG_FROM) return;
      active = true;
      document.body.style.cursor = "grabbing";
      document.body.style.userSelect = "none";
      window.getSelection()?.removeAllRanges();
    }
    move(e);
  };
  const up = () => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", up);
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
    if (active) {
      // The click that follows letting go must not select or open; only that one
      const swallow = (c: MouseEvent) => (c.stopPropagation(), c.preventDefault());
      window.addEventListener("click", swallow, { capture: true });
      setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 0);
    }
    end(active);
  };
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);
}
