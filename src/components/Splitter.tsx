import { useRef } from "react";
import { TRACK_INDEX, trackOf, type Side } from "../layout";
import { t } from "../i18n";

interface Props {
  side: Side;
  /** Sets the width of that column; `null` goes back to the default */
  onResize: (side: Side, width: number | null, store: boolean) => void;
}

/** Reads the drawn width of a column from the grid: its tracks are projects, sessions, line, files, line, deck. */
function widthOf(side: Side, grid: HTMLElement | null): number {
  const tracks = grid ? getComputedStyle(grid).gridTemplateColumns.split(" ").map(parseFloat) : [];
  return (side === "files" ? tracks[3] : tracks[1]) ?? 0;
}

/**
 * The hairline between two columns, in a grid track of no width. The line itself is the border of
 * the panel beside it; this only adds a wider grip over it that lights up under the mouse.
 * Drag or arrow keys resize, double click goes back to the default width.
 */
export function Splitter({ side, onResize }: Props) {
  // While dragging, the grid's template is written straight into the page: through the window's state
  // every movement of the mouse drew the whole window. The template as React set it comes back at the end
  const drag = useRef<{ x: number; width: number; grid: HTMLElement | null; template: string } | null>(null);
  const follow = (to: number) => {
    const d = drag.current;
    if (!d?.grid) return;
    // At the blanks between tracks, not those the browser puts into `minmax(240px, 22%)`
    const tracks = d.template.split(/ (?![^(]*\))/);
    tracks[TRACK_INDEX[side]] = trackOf(side, to);
    d.grid.style.gridTemplateColumns = tracks.join(" ");
  };
  const release = () => {
    const d = drag.current;
    if (d?.grid) d.grid.style.gridTemplateColumns = d.template;
    drag.current = null;
  };
  // Both columns stand left of their line: dragging to the right widens them
  const sign = 1;
  const grid = (e: { currentTarget: HTMLElement }) => e.currentTarget.closest<HTMLElement>("[data-columns]");

  return (
    <div className="relative z-20 w-0 shrink-0">
      <button
        type="button"
        aria-label={side === "files" ? t("Resize the file list") : t("Resize the session list")}
        title={t("Drag to resize · double click: default width")}
        className="absolute inset-y-0 -left-[3px] w-[7px] cursor-col-resize touch-none bg-clip-content px-[2px] outline-none hover:bg-ai/60 focus-visible:bg-ai/60"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          const g = grid(e);
          drag.current = { x: e.clientX, width: widthOf(side, g), grid: g, template: g?.style.gridTemplateColumns ?? "" };
        }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          follow(drag.current.width + sign * (e.clientX - drag.current.x));
        }}
        onPointerUp={(e) => {
          if (!drag.current) return;
          const { x, width } = drag.current;
          release();
          if (e.clientX !== x) onResize(side, width + sign * (e.clientX - x), true);
        }}
        onPointerCancel={release}
        onDoubleClick={() => onResize(side, null, true)}
        onKeyDown={(e) => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
          e.preventDefault();
          const step = (e.shiftKey ? 64 : 16) * (e.key === "ArrowRight" ? 1 : -1);
          onResize(side, widthOf(side, grid(e)) + sign * step, true);
        }}
      />
    </div>
  );
}
