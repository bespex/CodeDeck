import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import { RotateCcw } from "lucide-react";
import { useSessionMarks, type SessionMark } from "../assistant";
import { restyleSession } from "../backend";
import { t } from "../i18n";

/** As many as `identity::COLORS` in the backend and `--color-session-<n>` in index.css. */
const COLORS = 6;

/**
 * A session's short name in its colour: the same small sign wherever the session shows up. A session
 * of another project (an umbrella project and the ones below it see each other's) carries that
 * project's colour at its corner, so it reads the same in every list, however small the sign: a
 * filled dot at the bottom for one that runs in a project below, a ring at the top for one that
 * runs in the project above.
 *
 * `blocked`: why it cannot go on now (its account's limit is used up). The frame turns red instead of wearing
 * the session's colour, and the tooltip says why (user, 2026-12-19).
 */
export function SessionBadge({ mark, className = "", large = false, medium = false, titled = true, blocked }: { mark: SessionMark; className?: string; large?: boolean; medium?: boolean; titled?: boolean; blocked?: string | null }) {
  const other = mark.elsewhere;
  const title = other ? [mark.title, otherLine(other.name)].filter(Boolean).join(" · ") : mark.title;
  const size = large ? "size-3" : "size-2.5";
  const marks = useSessionMarks();
  const [editing, setEditing] = useState<{ x: number; y: number } | null>(null);
  // Only for this project's own sessions, in a project window: the sign of a session elsewhere is kept by its project
  const editable = marks.editable && !!mark.id && !other;
  const edit = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setEditing({ x: e.clientX, y: e.clientY });
  };
  return (
    <span
      onContextMenu={editable ? edit : undefined}
      title={titled ? [title, blocked].filter(Boolean).join("\n") || undefined : undefined}
      // `--badge`: its colour for a ring around it (`GoBadge`), so that the ring wears the session's colour
      style={{ ["--badge" as string]: mark.color, color: mark.color, background: `color-mix(in srgb, ${mark.color} 18%, transparent)`, borderColor: blocked ? "var(--color-problem)" : `color-mix(in srgb, ${mark.color} 45%, transparent)` }}
      className={`relative inline-flex shrink-0 items-center justify-center ${blocked ? "border-2" : "border"} leading-none font-semibold ${large ? "h-8 min-w-8 rounded-md px-1.5 text-[14px]" : medium ? "h-5 min-w-5 rounded px-1 text-[10px]" : "h-4 min-w-4 rounded px-1 text-[10px]"} ${className}`}
    >
      {mark.short}
      {other &&
        (other.where !== "above" ? (
          <span aria-hidden style={{ background: other.color }} className={`absolute -right-1 -bottom-1 rounded-full border-2 border-base ${size}`} />
        ) : (
          <span aria-hidden style={{ borderColor: other.color }} className={`absolute -top-1 -right-1 rounded-full border-2 bg-base ${size}`} />
        ))}
      {editing && mark.id && createPortal(<SignEditor mark={mark} id={mark.id} at={editing} onClose={() => setEditing(null)} />, document.body)}
    </span>
  );
}

/** The index of a session colour in `var(--color-session-<n>)`; `null` for any other colour. */
const colorIndex = (color: string) => {
  const m = /--color-session-(\d+)/.exec(color);
  return m ? Number(m[1]) : null;
};

/**
 * A session's sign of one's own choosing (T5, user 2026-11-30): its colour from the session colours, a short
 * name, or back to what it had by itself. Opens at the right mouse button on the sign, wherever it stands.
 */
function SignEditor({ mark, id, at, onClose }: { mark: SessionMark; id: string; at: { x: number; y: number }; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [short, setShort] = useState(mark.short);
  const [place, setPlace] = useState({ left: at.x, top: at.y });
  const current = colorIndex(mark.color);
  const close = useRef(onClose);
  close.current = onClose;

  // Inside the window, as a context menu would be
  useLayoutEffect(() => {
    const r = box.current?.getBoundingClientRect();
    if (!r) return;
    setPlace({ left: Math.max(4, Math.min(at.x, window.innerWidth - r.width - 4)), top: Math.max(4, Math.min(at.y, window.innerHeight - r.height - 4)) });
  }, [at]);

  useEffect(() => {
    const outside = (e: Event) => !box.current?.contains(e.target as Node) && close.current();
    const blur = () => close.current();
    window.addEventListener("mousedown", outside, true);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("mousedown", outside, true);
      window.removeEventListener("blur", blur);
    };
  }, []);

  const saveShort = () => {
    const value = short.trim();
    if (value && value !== mark.short) void restyleSession(id, null, value);
  };

  return (
    <div
      ref={box}
      role="dialog"
      aria-label={t("Sign of the session")}
      style={place}
      // Not on to the card or row below
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => (e.preventDefault(), e.stopPropagation())}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") onClose();
      }}
      className="surface-overlay fixed z-50 flex w-56 flex-col gap-2.5 rounded-lg p-3 text-[12px]"
    >
      <div className="truncate text-[11px] text-slate-500">{mark.title ?? t("Sign of the session")}</div>
      <div className="flex items-center justify-between gap-1.5">
        {Array.from({ length: COLORS }, (_, i) => {
          const color = `var(--color-session-${i})`;
          return (
            <button
              key={i}
              type="button"
              aria-label={t("Colour {n}", { n: i + 1 })}
              aria-pressed={i === current}
              onClick={() => void restyleSession(id, i, null)}
              style={{ color, background: `color-mix(in srgb, ${color} 18%, transparent)`, borderColor: `color-mix(in srgb, ${color} ${i === current ? 100 : 45}%, transparent)` }}
              className={`flex size-7 cursor-pointer items-center justify-center rounded-md border text-[12px] font-semibold outline-none hover:brightness-125 focus-visible:ring-2 focus-visible:ring-ai ${i === current ? "border-2" : ""}`}
            >
              {mark.short}
            </button>
          );
        })}
      </div>
      <label className="flex items-center gap-2 text-slate-400">
        <span className="shrink-0">{t("Short name")}</span>
        <input
          autoFocus
          value={short}
          maxLength={4}
          onChange={(e) => setShort(e.target.value)}
          onBlur={saveShort}
          onKeyDown={(e) => e.key === "Enter" && (saveShort(), onClose())}
          className="w-full min-w-0 rounded-md border border-line bg-base px-2 py-1 font-semibold text-slate-200 outline-none focus:border-ai"
        />
      </label>
      <button
        type="button"
        disabled={!mark.styled}
        title={mark.styled ? undefined : t("It wears the colour and name it got by itself")}
        onClick={() => (void restyleSession(id, null, null, true), onClose())}
        className="action-text inline-flex items-center gap-1.5 self-start text-slate-300 disabled:cursor-default disabled:text-slate-600"
      >
        <RotateCcw className="size-3.5" />
        {t("Reset")}
      </button>
    </div>
  );
}

/** Where a session of another project runs, in words: the tooltip and the line on the card. */
export function otherLine(name: string): string {
  return t("Session from {name}", { name });
}

/**
 * A session's sign that goes to it (user, 2026-11-30): a click to where it is reached (desktop app, else
 * terminal), a middle click to its terminal. One place, one effect, so it shows that it can be clicked: a
 * fine ring in its colour and more light on hover.
 */
export function GoBadge({ mark, large = false, medium = false, title, blocked, onGo, onTerminal }: { mark: SessionMark; large?: boolean; medium?: boolean; title: string; blocked?: string | null; onGo: () => void; onTerminal?: () => void }) {
  return (
    <button
      type="button"
      onClick={(e) => (e.stopPropagation(), onGo())}
      onAuxClick={(e) => e.button === 1 && onTerminal && (e.preventDefault(), e.stopPropagation(), onTerminal())}
      onMouseDown={(e) => e.button === 1 && e.preventDefault()}
      // What a click does, not the session's name (user, 2026-11-30: the name said nothing here); where it
      // runs, if in another project, after it
      title={[[title, mark.elsewhere && otherLine(mark.elsewhere.name)].filter(Boolean).join(" · "), blocked].filter(Boolean).join("\n")}
      aria-label={[title, blocked].filter(Boolean).join(" · ")}
      className={`group/go shrink-0 cursor-pointer outline-none ${large ? "rounded-md" : "rounded"}`}
    >
      {/* The sign itself answers, without a symbol beside it (user, 2026-11-30: the arrow was clumsy): a fine
          ring in the session's own colour and a little more light */}
      <SessionBadge
        mark={mark}
        large={large}
        medium={medium}
        titled={false}
        blocked={blocked}
        className="transition-[box-shadow,filter] duration-150 group-hover/go:shadow-[0_0_0_2px_var(--badge)] group-hover/go:brightness-125 group-focus-visible/go:shadow-[0_0_0_2px_var(--badge)]"
      />
    </button>
  );
}
