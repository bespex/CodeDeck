// The cards of the deck views (roadmap U8.4, rules in docs/KONZEPT.md 4.7 "Eine Karte, eine Frage"):
// a card answers one question of its tab; inside it only rows, subheadings and room, no further frame
// except the subject (an open diff, a picture) and the decision at its end. Its head is always the
// same: symbol in the colour of what it is about, title, count, note, actions, "?", one sentence.

import { createContext, useContext, type ReactNode } from "react";
import { CircleHelp, FileArchive, FileCode, FileImage, FileSpreadsheet, FileText, File as FileIcon, type LucideIcon } from "lucide-react";
import { Tooltip } from "../Tooltip";
import { CardContext } from "../blocks";
import { scratchKind } from "../../scratch";
import { t } from "../../i18n";

/**
 * What a card is about, for the colour of the symbol in its head; the colour says what, never where
 * (KONZEPT 4.7): yours (the plan), the AI's (what it was asked, what it did), new, to check, or
 * nothing in particular (figures, rules).
 */
export type SectionId = "plan" | "todo" | "new" | "look" | "ai" | "you" | "quiet";

/** The symbol in a card's head carries the section's colour; the surfaces stay neutral (user, 2026-11-27). */
const GLYPH: Record<SectionId, string> = { plan: "text-brand-soft", todo: "text-ai", new: "text-added", look: "text-changed", ai: "text-ai", you: "text-brand-soft", quiet: "text-slate-400" };
const SectionContext = createContext<SectionId>("todo");

/**
 * A section of the Workbench as a card: a calm surface with a hairline and a light shadow, its head
 * set off by a line, not by colour (look A of the sketch, user 2026-11-27: cards yes, but not colourful).
 * A container of its own, so its lists go to two columns by the card's width, not the window's.
 */
export function Zone({ section = "todo", children }: { section?: SectionId; children: ReactNode }) {
  return (
    <SectionContext.Provider value={section}>
      <CardContext.Provider value={true}>
        <section className="deck-card @container/zone min-w-0 overflow-hidden px-3 pb-3">{children}</section>
      </CardContext.Provider>
    </SectionContext.Provider>
  );
}

/** The head of a card: symbol in the section's colour, title, count, where from, and one sentence on what is in it. */
export function ZoneHead({ icon: Icon, title, count, note, says, aside, help }: { icon: LucideIcon; title: string; count?: number; note?: ReactNode; says?: string; aside?: ReactNode; help?: ReactNode }) {
  const section = useContext(SectionContext);
  return (
    <div className="deck-head -mx-3 mb-2.5 px-3 py-2.5">
      <div className="flex min-h-7 items-center gap-2">
        <Icon className={`size-4 shrink-0 ${GLYPH[section]}`} />
        {/* Title, count and note read as one line of text: on one baseline, a word's space apart */}
        <span className="flex min-w-0 items-baseline gap-1.5">
          <span className="shrink-0 text-[15px] font-semibold text-slate-100">{title}</span>
          {!!count && <span className="shrink-0 rounded-full bg-slate-500/20 px-1.5 text-[11px] font-semibold text-slate-300 tabular-nums">{count}</span>}
          {note && <span className="min-w-0 truncate text-[12px] text-slate-500">{note}</span>}
        </span>
        <span className="ml-auto flex shrink-0 items-center gap-1">
          {aside}
          {help && (
            <Tooltip content={<span className="flex flex-col">{help}</span>}>
              <span className="rounded p-1 text-slate-500 hover:text-slate-200" aria-label={t("More about this")}>
                <CircleHelp className="size-3.5" />
              </span>
            </Tooltip>
          )}
        </span>
      </div>
      {says && <div className="pl-6 text-[12px] text-slate-500">{says}</div>}
    </div>
  );
}

/** Nothing in a zone: one calm line with a symbol, not an empty box. */
export function ZoneEmpty({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return (
    <p className="flex items-center gap-2 rounded-md px-1 py-1.5 text-[12px] text-slate-500">
      <Icon className="size-4 shrink-0 text-slate-600" />
      <span>{children}</span>
    </p>
  );
}

export function ZoneRow(props: {
  icon: ReactNode;
  children: ReactNode;
  sub?: ReactNode;
  /** Quiet, at the right before the tools: size, time */
  meta?: ReactNode;
  aside?: ReactNode;
  className?: string;
  title?: string;
  onClick?: () => void;
  onDoubleClick?: () => void;
  draggable?: boolean;
  onDragStart?: (e: React.DragEvent) => void;
}) {
  return (
    <li
      title={props.title}
      onClickCapture={props.onClick}
      onDoubleClick={props.onDoubleClick}
      draggable={props.draggable}
      onDragStart={props.onDragStart}
      className={`group flex min-h-9 items-center gap-2.5 rounded-md px-1.5 py-1 hover:bg-raised/60 ${props.className ?? ""}`}
    >
      <span className="flex w-7 shrink-0 justify-center">{props.icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] text-slate-200">{props.children}</span>
        {props.sub && <span className="block truncate text-[11px] text-slate-500">{props.sub}</span>}
      </span>
      {props.meta && <span className="shrink-0 text-right text-[11px] whitespace-nowrap text-slate-500 tabular-nums">{props.meta}</span>}
      {props.aside && <span className="flex shrink-0 items-center gap-0.5">{props.aside}</span>}
    </li>
  );
}

/**
 * A file on one line, for long lists (New): symbol, name, a short tag, the size in a column of its
 * own so sizes line up, and the tools laid over the right end on hover instead of taking room.
 * What stays lit at rest (kept, attached) shows after the name.
 */
export function ZoneLine(props: {
  icon: ReactNode;
  name: ReactNode;
  tag?: ReactNode;
  rest?: ReactNode;
  meta?: ReactNode;
  tools?: ReactNode;
  title?: string;
  onClick?: () => void;
  onDoubleClick?: () => void;
  draggable?: boolean;
  onDragStart?: (e: React.DragEvent) => void;
}) {
  return (
    <li
      title={props.title}
      onClickCapture={props.onClick}
      onDoubleClick={props.onDoubleClick}
      draggable={props.draggable}
      onDragStart={props.onDragStart}
      className="group relative flex h-7 min-w-0 items-center gap-2 rounded px-1.5 hover:bg-raised/60"
    >
      <span className="flex w-4 shrink-0 justify-center">{props.icon}</span>
      <span className="min-w-0 truncate text-[13px] text-slate-200">{props.name}</span>
      {props.tag && <span className="shrink-0">{props.tag}</span>}
      {props.rest && <span className="flex shrink-0 items-center gap-0.5">{props.rest}</span>}
      <span className="flex-1" />
      <span className="w-14 shrink-0 text-right text-[11px] whitespace-nowrap text-slate-500 tabular-nums">{props.meta}</span>
      {props.tools && (
        <span className="absolute inset-y-0 right-0 hidden items-center gap-0.5 rounded-r bg-raised pr-1 pl-2 group-focus-within:flex group-hover:flex">{props.tools}</span>
      )}
    </li>
  );
}

/** A short coloured word after a name: where a file lies when that is the news (outside the project). */
export function ZoneTag({ tone = "changed", children }: { tone?: "changed" | "moved"; children: ReactNode }) {
  // Coloured words, no coloured box (KONZEPT 4.7: boxes of colour belong to the side columns)
  const cls = tone === "changed" ? "text-changed" : "text-moved";
  return <span className={`text-[11px] font-medium ${cls}`}>{children}</span>;
}

const KIND_ICON: Record<string, [LucideIcon, string]> = {
  draft: [FileText, "text-moved"],
  image: [FileImage, "text-added"],
  script: [FileCode, "text-ai"],
  data: [FileSpreadsheet, "text-changed"],
  backup: [FileArchive, "text-slate-400"],
  other: [FileIcon, "text-slate-400"],
};

/** The symbol of a file by its kind, in the kind's colour: the eye finds pictures, code and data. */
export function KindIcon({ path }: { path: string }) {
  const [Icon, tone] = KIND_ICON[scratchKind(path)] ?? KIND_ICON.other;
  return <Icon className={`size-4 ${tone}`} />;
}

/** "all 12" / "fewer" under a zone's first entries. */
export function MoreButton({ all, count, onClick }: { all: boolean; count: number; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="mt-1 ml-10 text-[12px] text-slate-500 hover:text-slate-200">
      {all ? t("Show fewer") : t("all {n}", { n: count })}
    </button>
  );
}
