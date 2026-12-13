// The tools of a row, shown while the mouse is on it: one look for every list (file tree, changes,
// overview). A framed box with dividers between kinds of tools, so it reads as this row's toolbar
// and one sees what belongs together. It appears left of what a row always shows (numbers, status,
// marks) and takes its room from the name only, so nothing that is always there moves.

import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Check, Pin, PinOff, Quote, type LucideIcon } from "lucide-react";
import { t } from "../i18n";
import { Tooltip, ToolTipBody } from "./Tooltip";

/**
 * The box. `show` names the hover that reveals it (a Tailwind class written out in full, so the
 * build finds it); `open` keeps it shown, e.g. while a menu it opened is up. Its clicks are its own,
 * not the row's (that may fold, select or open).
 */
export function HoverTools({ show = "group-hover:flex group-has-[:focus-visible]:flex", open = false, children }: { show?: string; open?: boolean; children: ReactNode }) {
  return (
    <span
      // An empty title: the row's own tooltip (e.g. "double-click: …") stays away while the
      // tools speak with theirs, so no two tooltips show at once
      title=""
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onAuxClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      // A floating surface like a menu (overlay tone, its edge, a small shadow): it must read as the place to
      // act, not as part of the row (user, 2026-12-09), yet stay smaller than a menu
      className={`${open ? "flex" : `hidden ${show}`} empty:hidden! h-[22px] shrink-0 items-center gap-0.5 rounded-md border border-overlay-line bg-overlay px-1 shadow-[0_1px_4px_var(--sx-shadow,rgb(0_0_0/0.4))]`}
    >
      {children}
    </span>
  );
}

/** Between kinds of tools in the box; gone at an end of it, where it divides nothing. */
export const ToolGap = () => <span className="mx-0.5 first:hidden last:hidden h-3.5 w-px bg-overlay-line" />;

/** One tool: an icon, its name and what it does in the tooltip, and how else to reach it. */
export function Tool(props: {
  icon: LucideIcon;
  label: string;
  says?: ReactNode;
  /** How else to reach it, in its own quiet line */
  hint?: string;
  /** On, e.g. pinned: in the accent */
  active?: boolean;
  /** Hands something to an AI (reference, second opinion): the icon in the AI colour */
  ai?: boolean;
  /** Finds it elsewhere ("Show in tree"): as easy to spot as the AI tools, in its own tone */
  find?: boolean;
  /** Destroys or ends something (trash, stop): red already at rest, last in the box behind a `ToolGap` */
  danger?: boolean;
  disabled?: boolean;
  onClick: (e: React.MouseEvent) => void;
  onAuxClick?: (e: React.MouseEvent) => void;
}) {
  const tone = props.active
    ? "text-brand-soft hover:text-slate-100"
    : props.ai
      ? "text-ai hover:text-slate-100"
      : props.find
        ? "text-moved hover:text-slate-100"
        : props.danger
          ? "text-problem/75 hover:bg-problem/20 hover:text-problem"
          : "text-slate-400 hover:text-slate-100";
  return (
    <Tooltip className="flex" content={<ToolTipBody label={props.label} says={props.says ?? ""} hint={props.hint} />}>
      <button
        type="button"
        aria-label={props.label}
        aria-pressed={props.active}
        disabled={props.disabled}
        onClick={props.onClick}
        onAuxClick={props.onAuxClick}
        className={`grid size-5 place-items-center rounded hover:bg-overlay-hover disabled:opacity-40 ${tone}`}
      >
        <props.icon className="size-3.5" />
      </button>
    </Tooltip>
  );
}


/**
 * "Copy reference": the one look everywhere (user, 2026-12-09), the quote mark in the AI colour, a tick for a
 * moment once copied. `text` is asked for only on the click.
 */
export function ReferenceTool({ text, says }: { text: () => string; says: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const done = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(done);
  }, [copied]);
  return <Tool ai icon={copied ? Check : Quote} label={copied ? t("Copied") : t("Copy reference")} says={says} onClick={() => void navigator.clipboard.writeText(text()).then(() => setCopied(true))} />;
}

/** Pin and unpin: the one look everywhere; pinned it is on (accent) and offers to unpin. */
export function PinTool({ pinned, says, onClick }: { pinned: boolean; says?: string; onClick: () => void }) {
  return <Tool icon={pinned ? PinOff : Pin} active={pinned} label={pinned ? t("Unpin") : t("Pin")} says={says} onClick={onClick} />;
}

/*
 * Tools at a fixed place that cover no sign (docs/ZEILENWERKZEUGE.md, user 2026-12-05). A row puts what it
 * always or sometimes shows on its right into `SignsWithTools`; the tools stand left of that, over the end
 * of the name. In a list with `useAlignedSigns` they stand left of the widest row's signs, so they are at the
 * same place in every row and cover no sign of any. The signs keep their own width: at rest the names lose
 * nothing (the file tree is narrow).
 */

/**
 * The signs of a row, the tools left of them. `aligned`: the tools stand where the list says
 * (`useAlignedSigns`), and these signs count for it; without, left of this row's own signs (a row unlike the
 * others, e.g. a repository's folder with its branch).
 */
export function SignsWithTools({ tools, children, aligned = true, className = "gap-2" }: { tools?: ReactNode; children: ReactNode; aligned?: boolean; className?: string }) {
  return (
    <span className="relative ml-auto flex shrink-0 justify-end">
      {tools && (
        // Solid underneath, without a soft edge: that one faded to the base colour and stood out as a band on a
        // hovered or chosen row (user, 2026-12-05)
        <span data-tools className="pointer-events-none absolute top-1/2 z-10 mr-1 flex -translate-y-1/2 items-center" style={{ right: aligned ? "max(var(--signs-w, 100%), 100%)" : "100%" }}>
          <span className="pointer-events-auto flex rounded-md bg-base">{tools}</span>
        </span>
      )}
      <span data-signs={aligned ? "" : undefined} className={`flex items-center ${className}`}>
        {children}
      </span>
    </span>
  );
}

/** Narrower than this (px), a list has no room to keep places free: its names are worth more (the file tree). */
const ROOMY = 440;

/** The kinds of signs with a place of their own in a list. */
const PLACES = ["pin", "flag", "opinion", "hint", "sessions", "state", "ai", "by", "facts"] as const;

/**
 * One kind of sign at its place in the row (docs/ZEILENWERKZEUGE.md, T61): as wide as the widest of its kind
 * in the list, so ⚑ stands under ⚑. A sign that is missing keeps its place free only right of one that is
 * there: what stands left of nothing costs the name no room. A narrow list keeps none (`ROOMY`). Its child renders
 * `null` when there is nothing to show; CSS does the rest (`.sign-place`).
 */
export function SignPlace({ kind, children }: { kind: (typeof PLACES)[number]; children: ReactNode }) {
  return (
    <span data-place={kind} className="sign-place" style={{ "--place-w": `var(--place-${kind}, 0px)`, "--place-d": `var(--place-${kind}-d, none)` } as CSSProperties}>
      {children}
    </span>
  );
}

/**
 * Sets `--signs-w` on the list to its widest row's signs, and the width of each kind of sign (`SignPlace`),
 * read again when rows come, go or change.
 * Only what this list holds counts: a nested list measures its own. A ref callback, so a list that
 * appears later (after loading, say) is measured too.
 */
export function useAlignedSigns<T extends HTMLElement>(): (list: T | null) => void {
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  return useCallback((list: T | null) => {
    stop.current?.();
    stop.current = null;
    if (!list) return;
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const set = (name: string, value: string) => {
          if (list.style.getPropertyValue(name) !== value) list.style.setProperty(name, value);
        };
        const roomy = list.clientWidth >= ROOMY;
        const places = new Map<string, number>();
        list.querySelectorAll<HTMLElement>("[data-place]").forEach((place) => {
          const sign = place.firstElementChild as HTMLElement | null;
          // The sign's own width, not the place's: that one would never get narrower again
          if (sign && place.closest("[data-signs-list]") === list) places.set(place.dataset.place!, Math.max(places.get(place.dataset.place!) ?? 0, sign.offsetWidth));
        });
        // All of them, also what this list has none of: it must not take the places of a list around it
        for (const kind of PLACES) {
          const w = roomy ? (places.get(kind) ?? 0) : 0;
          set(`--place-${kind}`, `${w}px`);
          set(`--place-${kind}-d`, w ? "flex" : "none");
        }
        let widest = 0;
        list.querySelectorAll<HTMLElement>("[data-signs]").forEach((signs) => {
          if (signs.closest("[data-signs-list]") === list) widest = Math.max(widest, signs.offsetWidth);
        });
        // Zero, not unset: a list in a list (the flags above the files) would take the edge of the one around it
        set("--signs-w", `${widest}px`);
      });
    };
    list.setAttribute("data-signs-list", "");
    measure();
    const changes = new MutationObserver(measure);
    changes.observe(list, { childList: true, subtree: true, characterData: true });
    const sizes = new ResizeObserver(measure);
    sizes.observe(list);
    stop.current = () => {
      cancelAnimationFrame(frame);
      changes.disconnect();
      sizes.disconnect();
    };
  }, []);
}

/** A list whose rows' signs line up (`useAlignedSigns`), for lists that have no element of their own to hold it. */
export function AlignedSigns({ className, children, as = "div" }: { className?: string; children: ReactNode; as?: "div" | "ul" }) {
  const ref = useAlignedSigns<HTMLElement>();
  const List = as;
  return (
    <List ref={ref} className={className}>
      {children}
    </List>
  );
}
