// "Look at this" on top of Changes (roadmap U10.2): the flags of every diff shown, in one list over
// all repositories, by weight. Each says why it is worth a look; it is done once looked at, asked
// about (a line comment for the next prompt) or marked fine as it is.

import { createContext, useEffect, useState } from "react";
import { Check, CircleCheckBig, Eye, EyeOff, Flag as FlagIcon, MessageSquarePlus, ScanSearch, type LucideIcon } from "lucide-react";
import {
  Bug,
  FileCode,
  FileWarning,
  FlaskConical,
  FlaskConicalOff,
  FolderX,
  Hash,
  Heading,
  KeyRound,
  Lightbulb,
  Link2Off,
  ListChecks,
  MessageSquareCode,
  Package,
  Pilcrow,
  Scale,
  ScrollText,
  ShieldOff,
  SquareTerminal,
  Trash2,
  Workflow,
} from "lucide-react";
import type { Guide, RepoStatus } from "../../backend";
import { flagKey, LANGUAGES, RULES, textOf, type Flag, type FlagKind, type FlagResult, type FlagWeight } from "../../flags";
import { addNote, notes, removeNote } from "../../notes";
import { useSessionMarks } from "../../assistant";
import { toProject } from "../../history";
import { SessionBadge } from "../SessionBadge";
import { HoverTools, Tool } from "../RowTools";
import { TooltipHint } from "../Tooltip";
import { plural, t } from "../../i18n";
import { Zone, ZoneHead } from "./zones";

/** What one diff shown in Changes found: reported by its scope, listed by the card. */
export interface Found {
  repo: RepoStatus;
  result: FlagResult;
  truncated: boolean;
  /** Shows the place: in Dirq if installed, else the diff here */
  look: (flag: Flag) => void;
  /** The session that wrote a file (repository-relative), if known */
  session: (path: string) => string | null;
}

/** How a scope reports what it found; `null` when it goes away. */
export const FoundContext = createContext<{
  report: (id: string, found: Found | null) => void;
  /** The project's guide files, project-relative */
  guides: Guide[];
  /** Shows a file's diff here (project-relative), when Dirq is not there to show it */
  reveal: (path: string) => void;
} | null>(null);

/** The symbol of a kind; a kind without one (new, or a user's rule) gets the general one. */
const ICON: Partial<Record<FlagKind, LucideIcon>> = {
  secret: KeyRound,
  "test-off": FlaskConicalOff,
  "test-only": FlaskConical,
  "tests-removed": FlaskConicalOff,
  "test-deleted": FlaskConicalOff,
  "check-off": ShieldOff,
  "deleted-dir": FolderX,
  deleted: Trash2,
  "section-gone": Heading,
  decision: Scale,
  number: Hash,
  "plan-done": ListChecks,
  ideas: Lightbulb,
  guide: ScrollText,
  rewritten: FileWarning,
  large: FileCode,
  dependency: Package,
  build: Workflow,
  executable: SquareTerminal,
  "section-renamed": Heading,
  "dead-link": Link2Off,
  debug: Bug,
  todo: MessageSquareCode,
  placeholder: Pilcrow,
  commented: MessageSquareCode,
  suppress: ShieldOff,
};

/** Reason and why in the language of the interface; a user's rule brings its own words, untranslated. */
function wordsOf(flag: Flag): { reason: string; why: string; ask: string } {
  const text = textOf(flag);
  return flag.text ? text : { reason: t(text.reason), why: t(text.why), ask: text.ask };
}

const WEIGHTS: { id: FlagWeight; title: () => string; tone: string; dot: string }[] = [
  { id: "check", title: () => t("Please check"), tone: "text-problem", dot: "bg-problem" },
  { id: "beyond", title: () => t("Reaches beyond the file"), tone: "text-changed", dot: "bg-changed" },
  { id: "tidy", title: () => t("Tidy up before the commit"), tone: "text-brand-soft", dot: "bg-brand-soft" },
];

// Looked at or fine as it is, per flag (`flagKey`), on this machine; the oldest go first
const STORE = "codedeck.flags";
const KEPT = 600;
type Mark = "seen" | "ok";
let marks = new Map<string, Mark>(load());
const listeners = new Set<() => void>();
function load(): [string, Mark][] {
  try {
    const v = JSON.parse(localStorage.getItem(STORE) ?? "[]");
    return Array.isArray(v) ? v.filter((e) => Array.isArray(e) && typeof e[0] === "string" && (e[1] === "seen" || e[1] === "ok")) : [];
  } catch {
    return [];
  }
}
function mark(key: string, m: Mark | null) {
  marks.delete(key);
  if (m) marks.set(key, m);
  marks = new Map([...marks].slice(-KEPT));
  try {
    localStorage.setItem(STORE, JSON.stringify([...marks]));
  } catch {
    // Remembering is a convenience only
  }
  listeners.forEach((l) => l());
}
function useMarks() {
  const [, setTick] = useState(0);
  useEffect(() => {
    const l = () => setTick((n) => n + 1);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
  return marks;
}

/** A short fingerprint, for the id of the line comment a question becomes. */
function hash(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}
const noteId = (key: string) => `flag:${hash(key)}`;

/** Whether a flag is still open (not looked at, asked about or marked fine), for rows outside the card. */
export function useFlagOpen(): (repo: string, flag: Flag) => boolean {
  const store = useMarks();
  const comments = notes.use();
  return (repo, flag) => {
    const key = flagKey(repo, flag);
    return !store.get(key) && !comments.some((n) => String(n.id) === noteId(key));
  };
}

/** The detail of a flag in words: a heading, "14 → 30", how much was in a deleted folder. */
function detailOf(f: Flag): string | null {
  if (!f.detail) return null;
  const [a, b] = f.detail.split("\u0000");
  switch (f.kind) {
    case "deleted-dir":
      return t("{files}, {lines}", { files: plural(Number(a), "file"), lines: plural(Number(b), "line") });
    case "deleted":
    case "test-deleted":
      return Number(a) ? plural(Number(a), "line") : null;
    case "number":
    case "section-renamed":
      return `${a} → ${b}`;
    case "large":
      return t("{n} new lines", { n: a });
    case "tests-removed":
      return t("{n} fewer", { n: a });
    case "commented":
      return plural(Number(a), "line");
    default:
      return f.detail;
  }
}

/** Finds shown per weight before "n more"; the dots in the tree point to the rest. */
const PER_GROUP = 4;

interface Row {
  key: string;
  flag: Flag;
  found: Found;
}

/** The card; nothing at all while no diff with changes is shown. */
/** The dot of a weight, as in the card's groups: in the tree beside a file that has a hint. */
export const weightDot = (w: FlagWeight) => WEIGHTS.find((x) => x.id === w)?.dot ?? "bg-slate-500";

/**
 * What is still open in "Look at this" for some finds (one repository's): how many, and per file
 * (repository-relative) the heaviest weight. Open = not looked at, asked about or marked fine.
 */
export function useOpenFlags(found: Found[]): { open: number; weightOf: (path: string) => FlagWeight | null } {
  const store = useMarks();
  const comments = notes.use();
  const rows = found.flatMap((f) => f.result.flags.map((flag) => ({ key: flagKey(f.repo.path, flag), flag })));
  const open = rows.filter((r) => !store.get(r.key) && !comments.some((n) => String(n.id) === noteId(r.key)));
  const order = WEIGHTS.map((w) => w.id);
  const by = new Map<string, FlagWeight>();
  for (const r of open) {
    const had = by.get(r.flag.path);
    if (!had || order.indexOf(r.flag.weight) < order.indexOf(had)) by.set(r.flag.path, r.flag.weight);
  }
  return { open: open.length, weightOf: (path) => by.get(path) ?? null };
}

export function LookCard({ found, several }: { found: Found[]; several: boolean }) {
  const store = useMarks();
  const comments = notes.use();
  const [showOk, setShowOk] = useState(false);
  const [asking, setAsking] = useState<string | null>(null);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [unfolded, setUnfolded] = useState<FlagWeight[]>([]);
  const changed = found.reduce((n, f) => n + f.result.flags.length + f.result.clean, 0);
  if (found.length === 0 || changed === 0) return null;

  const rows: Row[] = found.flatMap((f) => f.result.flags.map((flag) => ({ key: flagKey(f.repo.path, flag), flag, found: f })));
  const asked = (r: Row) => comments.some((n) => String(n.id) === noteId(r.key));
  const state = (r: Row): "asked" | Mark | null => (asked(r) ? "asked" : (store.get(r.key) ?? null));
  const hidden = rows.filter((r) => state(r) === "ok");
  const open = rows.filter((r) => !state(r)).length;
  const clean = found.reduce((n, f) => n + f.result.clean, 0);
  const noRules = [...new Set(found.flatMap((f) => f.result.noRules))];
  const cut = found.some((f) => f.truncated);

  return (
    <Zone section="look">
      <ZoneHead
        icon={ScanSearch}
        title={t("Look at this")}
        count={open}
        says={rows.length ? t("What is risky or surprising in these changes. Done once you looked at it, asked about it or marked it fine.") : undefined}
        aside={
          hidden.length > 0 && (
            <button type="button" onClick={() => setShowOk(!showOk)} className="action-text text-[12px] text-slate-400">
              {showOk ? t("Hide those marked fine") : t("{n} marked fine", { n: hidden.length })}
            </button>
          )
        }
        help={
          <>
            <span>{t("CodeDeck checks the diff by fixed rules, it does not understand the code. Nothing listed does not mean nothing is wrong.")}</span>
            <TooltipHint>{t("“What is checked?” at the bottom of the card lists every rule.")}</TooltipHint>
          </>
        }
      />
      {rows.length === 0 && (
        <p className="flex items-center gap-2 px-1 py-1 text-[12px] text-slate-500">
          <CircleCheckBig className="size-4 shrink-0 text-added" />
          {t("Nothing that stands out in {files}.", { files: plural(clean, "file") })}
        </p>
      )}
      {WEIGHTS.map((w) => {
        const all = rows.filter((r) => r.flag.weight === w.id && (showOk || state(r) !== "ok"));
        if (!all.length) return null;
        // A big change can bring dozens of finds; the card must not push the files out of sight.
        // Open ones first, so what is cut off is what was dealt with already
        const sorted = [...all.filter((r) => !state(r)), ...all.filter((r) => state(r))];
        const whole = unfolded.includes(w.id) || sorted.length <= PER_GROUP + 1;
        const list = whole ? sorted : sorted.slice(0, PER_GROUP);
        return (
          <div key={w.id} className="mb-2.5 last:mb-0">
            <h4 className="mb-1 flex items-center gap-1.5 px-1.5 text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
              <span className={`size-1.5 rounded-full ${w.dot}`} />
              {w.title()}
            </h4>
            <ul>
              {list.map((r) => (
                <FlagRow key={r.key} row={r} tone={w.tone} several={several} state={state(r)} asking={asking === r.key} onAsk={(on) => setAsking(on ? r.key : null)} />
              ))}
            </ul>
            {sorted.length > PER_GROUP + 1 && (
              <button
                type="button"
                aria-expanded={whole}
                onClick={() => setUnfolded(whole ? unfolded.filter((x) => x !== w.id) : [...unfolded, w.id])}
                className="action-text ml-7 text-[12px] text-slate-400"
              >
                {whole ? t("Show less") : t("{n} more", { n: sorted.length - PER_GROUP })}
              </button>
            )}
          </div>
        );
      })}
      {/* What was checked, and what was not: always said, the rules themselves on request */}
      <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 px-1.5 text-[12px] text-slate-500 ${rows.length ? "mt-2 border-t border-line/50 pt-2" : ""}`}>
        {rows.length > 0 && clean > 0 && <span>{t("{files} without anything that stands out.", { files: plural(clean, "more file") })}</span>}
        {noRules.length > 0 && <span className="text-changed">{t("No language rules for {exts}: only the checks for every file.", { exts: noRules.map((e) => `.${e}`).join(", ") })}</span>}
        {cut && <span className="text-changed">{t("The diff was cut off at its size limit: lines beyond it were not checked.")}</span>}
        <button type="button" aria-expanded={rulesOpen} onClick={() => setRulesOpen(!rulesOpen)} className="action-text ml-auto flex items-center gap-1 text-slate-400">
          <ListChecks className="size-3.5" />
          {rulesOpen ? t("Hide the rules") : t("What is checked?")}
        </button>
      </div>
      {rulesOpen && <Checked />}
    </Zone>
  );
}

function FlagRow({ row, tone, several, state, asking, onAsk }: { row: Row; tone: string; several: boolean; state: "asked" | Mark | null; asking: boolean; onAsk: (on: boolean) => void }) {
  const { flag, found } = row;
  const words = wordsOf(flag);
  const Icon = ICON[flag.kind] ?? FlagIcon;
  const sessions = useSessionMarks();
  const session = found.session(flag.path);
  const badge = session ? sessions.of(session) : null;
  const done = state !== null;
  const detail = detailOf(flag);
  const where = `${flag.path}${flag.line ? `:${flag.line}` : ""}`;
  const look = () => {
    found.look(flag);
    if (!state) mark(row.key, "seen");
  };
  return (
    <li className={`group relative rounded-md px-1.5 py-1.5 hover:bg-raised/60 ${done ? "opacity-55 hover:opacity-100" : ""}`} onDoubleClick={look} title={t("Double-click: show the place")}>
      <div className="flex gap-2.5">
        <Icon className={`mt-[3px] size-4 shrink-0 ${done ? "text-slate-500" : tone}`} />
        <div className="min-w-0 flex-1">
          {/* As high as the tools that appear on hover, so the row does not grow under the mouse */}
          <div className="flex h-[22px] min-w-0 items-center gap-2">
            <span className="shrink-0 text-[13px] font-medium text-slate-100">{words.reason}</span>
            {detail && <span className="min-w-0 shrink truncate text-[12px] text-slate-300">{detail}</span>}
            <span className="min-w-0 truncate font-mono text-[12px] text-slate-500">{where}</span>
            {flag.count > 1 && <span className="shrink-0 text-[11px] text-slate-500">{t("{n}×", { n: flag.count })}</span>}
            {several && found.repo.path && <span className="shrink-0 rounded bg-raised px-1 text-[10px] text-slate-400">{found.repo.name}</span>}
            {badge && <SessionBadge mark={badge} />}
            <span className="flex-1" />
            {state === "seen" && (
              <span className="flex shrink-0 items-center gap-1 text-[11px] text-added group-hover:hidden">
                <Check className="size-3.5" />
                {t("looked at")}
              </span>
            )}
            {state === "asked" && (
              <span className="flex shrink-0 items-center gap-1 text-[11px] text-brand-soft group-hover:hidden">
                <MessageSquarePlus className="size-3.5" />
                {t("asked")}
              </span>
            )}
            {state === "ok" && <span className="shrink-0 text-[11px] text-slate-500 group-hover:hidden">{t("fine as it is")}</span>}
            <HoverTools open={asking}>
              <Tool icon={Eye} label={t("Show the place")} says={t("Opens the change at this place")} onClick={look} />
              <Tool
                icon={MessageSquarePlus}
                label={state === "asked" ? t("Take the question back") : t("Ask the AI about it")}
                says={state === "asked" ? t("Removes the question from To do in the Workbench") : t("Notes a question about this place under To do in the Workbench")}
                active={state === "asked" || asking}
                onClick={() => (state === "asked" ? removeNote(noteId(row.key)) : onAsk(!asking))}
              />
              <Tool
                icon={EyeOff}
                label={state === "ok" ? t("Show it again") : t("Fine as it is")}
                says={state === "ok" ? t("Lists it as open again") : t("Hides it: you know about it and it is fine")}
                active={state === "ok"}
                onClick={() => mark(row.key, state === "ok" ? null : "ok")}
              />
            </HoverTools>
          </div>
          {/* The line takes the width there is, the explanation stands at the right, with clear space between
              (user, 2026-11-30: the line was cut early though the row had room) */}
          <div className="flex min-w-0 items-center gap-6 text-[12px] text-slate-500">
            {flag.snippet && <code className={`min-w-0 shrink truncate rounded bg-base px-1 font-mono text-[11px] ${flag.removed ? "text-problem/80 line-through decoration-problem/40" : "text-slate-300"}`}>{flag.snippet}</code>}
            <span className={`min-w-0 shrink truncate ${flag.snippet ? "ml-auto text-right" : ""}`}>{words.why}</span>
          </div>
        </div>
      </div>
      {asking && <Ask row={row} session={session} onDone={() => onAsk(false)} />}
    </li>
  );
}

/** The question, editable before it goes; in English, as everything the AI gets. */
function Ask({ row, session, onDone }: { row: Row; session: string | null; onDone: () => void }) {
  const { flag, found } = row;
  const [text, setText] = useState(wordsOf(flag).ask);
  const send = () => {
    if (!text.trim()) return;
    addNote(toProject(found.repo, flag.path.replace(/\/$/, "")), flag.line ?? 1, flag.snippet ?? "", text, session, noteId(row.key));
    onDone();
  };
  return (
    <div className="mt-1.5 ml-6.5 flex gap-2">
      <input
        autoFocus
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") send();
          if (e.key === "Escape") onDone();
        }}
        className="h-7 min-w-0 flex-1 rounded-md border border-line bg-base px-2 text-[12px] text-slate-200 focus:border-brand-soft focus:outline-none"
      />
      <button type="button" onClick={send} className="flex items-center gap-1 rounded-md bg-brand px-2.5 text-[12px] font-medium text-white hover:bg-brand-soft">
        <MessageSquarePlus className="size-3.5" />
        {t("Add comment")}
      </button>
    </div>
  );
}

/** "What is checked": read from the registry of rules, so a new rule explains itself here. Two columns where the card is wide. */
function Checked() {
  const layer = (n: 1 | 2, title: string) => (
    <div className="min-w-0">
      <h4 className="mb-1 text-[10px] font-semibold tracking-wider text-slate-500 uppercase">{title}</h4>
      <ul className="flex flex-col gap-1">
        {RULES.filter((r) => r.layer === n).map((r) => (
          <li key={r.id} className="flex gap-1.5">
            <span className="mt-[7px] size-1 shrink-0 rounded-full bg-slate-600" />
            <span>{t(r.about)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
  return (
    <div className="deck-well mt-2 grid grid-cols-1 gap-x-6 gap-y-3 p-3 text-[12px] text-slate-400 @lg/zone:grid-cols-2">
      {layer(1, t("For every file"))}
      {layer(2, t("By kind of file: {kinds}", { kinds: ["Markdown", ...LANGUAGES.map((l) => l.name)].join(", ") }))}
    </div>
  );
}
