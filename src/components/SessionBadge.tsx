import type { SessionMark } from "../assistant";
import { t } from "../i18n";

/**
 * A session's short name in its colour: the same small sign wherever the session shows up. A session
 * of another project (an umbrella project and the ones below it see each other's) carries that
 * project's colour at its corner, so it reads the same in every list, however small the sign: a
 * filled dot at the bottom for one that runs in a project below, a ring at the top for one that
 * runs in the project above.
 */
export function SessionBadge({ mark, className = "", large = false, titled = true }: { mark: SessionMark; className?: string; large?: boolean; titled?: boolean }) {
  const other = mark.elsewhere;
  const title = other ? [mark.title, otherLine(other.where, other.name)].filter(Boolean).join(" · ") : (mark.title ?? undefined);
  const size = large ? "size-3" : "size-2.5";
  return (
    <span
      title={titled ? title : undefined}
      // `--badge`: its colour for a ring around it (`GoBadge`), so that the ring wears the session's colour
      style={{ ["--badge" as string]: mark.color, color: mark.color, background: `color-mix(in srgb, ${mark.color} 18%, transparent)`, borderColor: `color-mix(in srgb, ${mark.color} 45%, transparent)` }}
      className={`relative inline-flex shrink-0 items-center justify-center border leading-none font-semibold ${large ? "h-8 min-w-8 rounded-md px-1.5 text-[14px]" : "h-4 min-w-4 rounded px-1 text-[10px]"} ${className}`}
    >
      {mark.short}
      {other &&
        (other.where === "below" ? (
          <span aria-hidden style={{ background: other.color }} className={`absolute -right-1 -bottom-1 rounded-full border-2 border-base ${size}`} />
        ) : (
          <span aria-hidden style={{ borderColor: other.color }} className={`absolute -top-1 -right-1 rounded-full border-2 bg-base ${size}`} />
        ))}
    </span>
  );
}

/** Where a session of another project runs, in words: the tooltip and the line on the card. */
export function otherLine(where: "below" | "above", name: string): string {
  return where === "below" ? t("Runs in {name}", { name }) : t("Runs in {name} (above)", { name });
}

/**
 * A session's sign that goes to it (user, 2026-11-30): a click to where it is reached (desktop app, else
 * terminal), a middle click to its terminal. One place, one effect, so it shows that it can be clicked: a
 * fine ring in its colour and more light on hover.
 */
export function GoBadge({ mark, large = false, title, onGo, onTerminal }: { mark: SessionMark; large?: boolean; title: string; onGo: () => void; onTerminal?: () => void }) {
  return (
    <button
      type="button"
      onClick={(e) => (e.stopPropagation(), onGo())}
      onAuxClick={(e) => e.button === 1 && onTerminal && (e.preventDefault(), e.stopPropagation(), onTerminal())}
      onMouseDown={(e) => e.button === 1 && e.preventDefault()}
      // What a click does, not the session's name (user, 2026-11-30: the name said nothing here); where it
      // runs, if in another project, after it
      title={[title, mark.elsewhere && otherLine(mark.elsewhere.where, mark.elsewhere.name)].filter(Boolean).join(" · ")}
      aria-label={title}
      className={`group/go shrink-0 cursor-pointer outline-none ${large ? "rounded-md" : "rounded"}`}
    >
      {/* The sign itself answers, without a symbol beside it (user, 2026-11-30: the arrow was clumsy): a fine
          ring in the session's own colour and a little more light */}
      <SessionBadge
        mark={mark}
        large={large}
        titled={false}
        className="transition-[box-shadow,filter] duration-150 group-hover/go:shadow-[0_0_0_2px_var(--badge)] group-hover/go:brightness-125 group-focus-visible/go:shadow-[0_0_0_2px_var(--badge)]"
      />
    </button>
  );
}
