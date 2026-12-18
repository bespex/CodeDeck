// Starting a new session (U13.0, user 2026-11-30): at the left of the line under the session column's header,
// and from a prepared prompt's card (`useStarter`, `StartField` with the prompt's text).
// A click on the button starts at once with the account it shows; ▾ opens the start field: the account (with
// its usage and state), a first prompt (a prepared one or free text) and "only reading". There is no main
// account of a project: the account chosen last is remembered as the next one's default.

import { ArrowUpRight, ChevronDown, Loader, MessagesSquare, Plus, Settings } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { awaitDeckStart, setDeckSettings, startsInDeck, useDeckSettings } from "../talk";
import { openSettings, promptRead, setProject, startSession, type Account, type AssistantState, type ProjectInfo } from "../backend";
import { useAccounts } from "../accounts";
import { useNow } from "../attention";
import { LOCALE, since, t } from "../i18n";
import { useProjectAccount, useProjectLook } from "../projectLook";
import { usePreparedPrompts } from "../prompts";
import { blockedUntil, limitsOf, resetAt, STANDING_FILL, worst, type Limit } from "../usage";
import { usePopover } from "./ProjectHeader";
import { AccountMark } from "./ProjectMark";
import { store } from "../store";
import { useSessionMarks } from "../assistant";
import { SessionBadge } from "./SessionBadge";


// Asked from elsewhere (the Conversation tab explains how to start a session there): the start field opens
const fieldWanted = store(0);

/** Opens the start field of a new session, as its ▾ does. */
export const openStartField = () => fieldWanted.set((n) => n + 1);

/** From this share of a limit on, the button offers another account (as the relay does, docs/ARBEITSMODI.md 4). */
const TIGHT = 90;

interface Standing {
  limits: Limit[];
  /** Its limit is used up until then (Unix ms) */
  blocked: number | null;
  tight: boolean;
}

/**
 * How a session starts here, for the button and for the cards of prepared prompts: the accounts, the one
 * offered (the one chosen last, another when its limit is nearly used up), and `start`, which remembers the
 * account and gives the tmux session it started in.
 */
export function useStarter(project: ProjectInfo | null, assistant: AssistantState) {
  const now = useNow();
  const look = useProjectLook(project?.path);
  const remembered = useProjectAccount(assistant, look).account;
  // Accounts of tools CodeDeck can start; a backup is no account to work in
  const tools = assistant.harnesses.filter((h) => h.capabilities.launch);
  const all = useAccounts();
  const accounts = useMemo(() => all.filter((a) => a.kind !== "backup" && tools.some((h) => h.id === a.harness)), [all, tools]);
  const standing = (a: Account): Standing => {
    const limits = limitsOf(assistant.usage.find((u) => u.account === a.dir), now);
    return { limits, blocked: blockedUntil(assistant.usage, a.dir, now), tight: limits.some((l) => l.window.used >= TIGHT) };
  };
  // What a click starts with: the account chosen last, unless its limit is (nearly) used up and another
  // connected one has room. It says so, it does not switch in silence
  const fallback = remembered ?? accounts[0] ?? null;
  const roomy = (a: Account) => a.connected && !standing(a).tight && standing(a).blocked === null;
  const offered = fallback && !roomy(fallback) ? (accounts.find((a) => a.dir !== fallback.dir && roomy(a)) ?? fallback) : fallback;
  const switched = !!offered && !!fallback && offered.dir !== fallback.dir;
  const [busy, setBusy] = useState(false);
  const deckOff = useDeckSettings().off;
  const toolOf = (a: Account | null) => tools.find((h) => h.id === (a?.harness ?? tools[0]?.id));
  // Whether a session of this account can be led from the deck (and that is not switched off for its tool)
  const canConverse = (a: Account | null) => !!toolOf(a)?.capabilities.converse && !deckOff.includes(toolOf(a)?.id ?? "");
  /** Starts a session; the tmux session it runs in (null: one runs there already). `deck`: where the start
   *  field said it runs; without it the place chosen last counts. */
  const start = async (account: Account | null, prompt?: string, readOnly?: boolean, deck?: boolean): Promise<string | null> => {
    if (!project || busy) return null;
    setBusy(true);
    try {
      // Remembered first: the backend starts with the project's account
      if (account && account.dir !== remembered?.dir) await setProject(project.path, "account", account.dir);
      // The field's own choice, not the setting read back: that may still be the one before (user, 2026-12-18:
      // started "In the deck", ran in a terminal)
      const inDeck = deck === undefined ? startsInDeck(toolOf(account)?.id ?? "", canConverse(account)) : deck && canConverse(account);
      if (inDeck) awaitDeckStart();
      return await startSession(project.path, true, prompt, readOnly, inDeck);
    } finally {
      setBusy(false);
    }
  };
  const canReadOnly = (a: Account | null) => !!tools.find((h) => h.id === (a?.harness ?? tools[0]?.id))?.capabilities.readOnly;
  // The backend knows: the project's tool starts sessions, and tmux is there (the bell says what lacks)
  return { can: assistant.canStart && !!project, accounts, offered, fallback, switched, standing, start, busy, canReadOnly, canConverse, now };
}
export type Starter = ReturnType<typeof useStarter>;

export function NewSession({ project, assistant }: { project: ProjectInfo | null; assistant: AssistantState }) {
  const field = usePopover<HTMLDivElement>();
  const starter = useStarter(project, assistant);
  const { offered, fallback, switched, busy } = starter;
  const [note, setNote] = useState<string | null>(null);
  const wanted = fieldWanted.use();
  useEffect(() => {
    if (wanted > 0) field.setOpen(true);
  }, [wanted]);
  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => setNote(null), 6000);
    return () => clearTimeout(timer);
  }, [note]);
  const start = async (account: Account | null, prompt?: string, readOnly?: boolean, deck?: boolean) => {
    try {
      const name = await starter.start(account, prompt, readOnly, deck);
      field.setOpen(false);
      // One in the deck shows itself: its conversation opens
      if (name && (deck ?? startsInDeck(account?.harness ?? "", starter.canConverse(account)))) setNote(null);
      else setNote(name ? t("Started in tmux {name}", { name }) : t("A session runs there already"));
    } catch (e) {
      setNote(String(e));
    }
  };
  useDeckSettings();
  const deck = startsInDeck(offered?.harness ?? "", starter.canConverse(offered));
  if (!assistant.canStart) return null;
  const where = deck ? t("in the deck") : t("remote");
  const title = !offered
    ? t("New session {where}", { where })
    : switched
      ? t("{account} has little left: starts with {other}", { account: fallback!.name, other: offered.name }) + ` · ${where}`
      : t("New session {where} with {account}", { where, account: offered.name });
  return (
    <div ref={field.ref} className="flex min-w-0 items-center">
      <div className={`flex h-7 min-w-0 items-center rounded-md border ${field.open ? "border-line bg-raised" : "border-line"}`}>
        <button
          type="button"
          disabled={!project || busy}
          title={title}
          onClick={() => void start(offered)}
          className="flex h-full min-w-0 items-center gap-1.5 rounded-l-md px-2 text-[12px] font-medium text-slate-200 hover:bg-raised disabled:opacity-60"
        >
          {busy ? <Loader className="size-3.5 shrink-0 animate-spin" /> : <Plus className="size-3.5 shrink-0" />}
          {/* Where a click starts it: the place chosen last, unless the account's tool cannot run there */}
          {deck ? <MessagesSquare className="size-3.5 shrink-0 text-ai" /> : <ArrowUpRight className="size-3.5 shrink-0 text-slate-400" />}
          {offered && (
            <span className={`flex min-w-0 items-center gap-1 font-normal ${switched ? "text-changed" : "text-slate-400"}`}>
              <span className="flex shrink-0">
                <AccountMark account={offered} size={12} />
              </span>
              <span className="truncate">{offered.name}</span>
            </span>
          )}
        </button>
        <button
          type="button"
          disabled={!project}
          aria-haspopup="dialog"
          aria-expanded={field.open}
          title={t("Choose where, the account and a first prompt")}
          onClick={() => field.setOpen(!field.open)}
          className="flex h-full items-center rounded-r-md border-l border-line px-1.5 text-slate-500 hover:bg-raised hover:text-slate-100"
        >
          <ChevronDown className="size-3" />
        </button>
      </div>
      {field.open && <StartField starter={starter} onStart={(a, p, r, d) => void start(a, p, r, d)} onClose={() => field.setOpen(false)} />}
      {note && !field.open && <p className="selectable surface-overlay absolute top-full left-1.5 z-30 mt-1 max-w-[340px] rounded-md px-2.5 py-1.5 text-[12px] text-slate-200">{note}</p>}
    </div>
  );
}

/** The start field under the button (variant A of `.scratch/start-neu`): where it runs first, as two tiles, the
 *  accounts that can run there, a first prompt (none, a prepared one or own text), only reading. Enter (Ctrl+Enter
 *  in the text) starts. */
export function StartField({ starter, initialText, below = true, anchor, onStart, onClose }: { starter: Starter; initialText?: string; below?: boolean; anchor?: HTMLElement | null; onStart: (account: Account | null, prompt: string, readOnly: boolean, deck: boolean) => void; onClose: () => void }) {
  // Given an anchor, the field floats over the whole window above it: inside a box that scrolls or clips
  // (Ready to start, at the foot of the column) it was cut off (user, 2026-12-17)
  const [at, setAt] = useState<{ left: number; bottom: number } | null>(null);
  useLayoutEffect(() => {
    if (!anchor) return;
    const place = () => {
      const r = anchor.getBoundingClientRect();
      setAt({ left: Math.max(12, Math.min(r.left, window.innerWidth - FIELD_WIDTH - 12)), bottom: window.innerHeight - r.top + 4 });
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [anchor]);
  const { accounts, offered: first, canReadOnly, canConverse, standing, busy, now } = starter;
  const marks = useSessionMarks();
  // The place counts first: it decides which accounts can be chosen. In the deck only where an account's tool can be led
  const deckChosen = useDeckSettings().start;
  const deckable = accounts.filter((a) => canConverse(a));
  const deckPossible = deckable.length > 0 || (accounts.length === 0 && canConverse(null));
  const inDeck = deckChosen && deckPossible;
  const offeredHere = (list: Account[]) => (first && list.some((a) => a.dir === first.dir) ? first : (list.find((a) => a.connected && standing(a).blocked === null) ?? list[0] ?? null));
  const shownAccounts = inDeck ? deckable : accounts;
  const [picked, setPicked] = useState<Account | null>(first);
  const chosen = picked && shownAccounts.some((a) => a.dir === picked.dir) ? picked : offeredHere(shownAccounts);
  // A card's own prompt is given with the field: no choice, its text only
  const [from, setFrom] = useState<string>(initialText !== undefined ? OWN : NONE);
  const [text, setText] = useState(initialText ?? "");
  useEffect(() => {
    if (initialText !== undefined) setText(initialText);
  }, [initialText]);
  const [readOnly, setReadOnly] = useState(false);
  const prompts = usePreparedPrompts().prompts?.filter((p) => !p.started);
  const area = useRef<HTMLTextAreaElement>(null);
  const pick = (name: string) => {
    setFrom(name);
    if (name === NONE) return setText("");
    if (name === OWN) return setTimeout(() => area.current?.focus(), 0);
    promptRead(name)
      .then((body) => setText(body))
      .catch(() => setText(""));
  };
  const blocked = chosen ? standing(chosen).blocked : null;
  const reading = canReadOnly(chosen);
  const go = () => !busy && blocked === null && onStart(chosen, from === NONE ? "" : text, reading && readOnly, inDeck);
  const place = (deck: boolean) => {
    if (deck && !deckPossible) return;
    setDeckSettings({ start: deck });
  };
  const field = (
    <div
      role="dialog"
      aria-label={t("Start a session")}
      // Outside its popover in the DOM when it floats: a click in it must not count as a click elsewhere
      onMouseDown={anchor ? (e) => e.nativeEvent.stopPropagation() : undefined}
      style={anchor ? { position: "fixed", left: at?.left ?? 0, bottom: at?.bottom ?? 0, visibility: at ? "visible" : "hidden" } : undefined}
      onKeyDown={(e) => {
        if (e.key !== "Enter") return;
        // In the text a plain Enter is a new line
        if (e.target === area.current && !(e.ctrlKey || e.metaKey)) return;
        e.preventDefault();
        go();
      }}
      className={`surface-overlay z-30 flex w-[440px] max-w-[calc(100vw-24px)] flex-col gap-3 rounded-lg p-3 text-[12px] whitespace-normal ${anchor ? "z-50" : `absolute left-1.5 ${below ? "top-full mt-1" : "bottom-full mb-1"}`}`}
    >
      <section className="flex flex-col gap-1.5">
        <h3 className={HEAD}>{t("Where")}</h3>
        <div role="radiogroup" aria-label={t("Where it runs")} className="grid grid-cols-2 gap-2">
          <PlaceTile
            on={inDeck}
            disabled={!deckPossible}
            onClick={() => place(true)}
            icon={<MessagesSquare className="size-3.5 text-ai" />}
            name={t("In the deck")}
            tag={t("unofficial")}
            about={deckPossible ? t("You write in the Conversation tab. No terminal.") : t("None of your accounts' tools can be led from CodeDeck.")}
            title={t("Unofficial: it uses the tool's interface for programs, which the tool does not document and may change.")}
          />
          <PlaceTile on={!inDeck} onClick={() => place(false)} icon={<ArrowUpRight className="size-3.5" />} name={t("Remote")} about={t("Runs in tmux: terminal, desktop, browser.")} title={t("As ever: you write to it in its terminal or desktop app")} />
        </div>
      </section>
      <section className="flex flex-col gap-1.5">
        <h3 className={HEAD}>{t("Account")}</h3>
        <div role="radiogroup" aria-label={t("Account")} className="flex flex-wrap gap-1.5">
          {accounts.map((a) => {
            const on = chosen?.dir === a.dir;
            // In the deck, an account whose tool cannot be led there stays in sight, greyed, and says why
            const unfit = inDeck && !canConverse(a);
            return (
              <button
                key={a.dir}
                type="button"
                role="radio"
                aria-checked={on}
                disabled={unfit}
                title={unfit ? t("{account} cannot run in the deck: its tool offers no interface CodeDeck can lead a conversation through. Choose Remote to start it.", { account: a.name }) : a.dir}
                onClick={() => setPicked(a)}
                className={`flex items-center gap-1.5 rounded-full border py-0.5 pr-2.5 pl-1.5 disabled:cursor-not-allowed disabled:border-dashed disabled:opacity-45 ${on ? "border-ai bg-ai/10 text-slate-100" : "border-line text-slate-300 enabled:hover:border-slate-500"}`}
              >
                <AccountMark account={a} size={14} />
                <span className="max-w-[16ch] truncate">{a.name}</span>
                {unfit ? <span className="text-[11px] text-slate-500">{t("not in the deck")}</span> : <AccountState account={a} standing={standing(a)} now={now} small />}
              </button>
            );
          })}
        </div>
        {accounts.length === 0 && <p className="text-slate-400">{t("No account set up yet: the tool starts with its own configuration.")}</p>}
        <button type="button" onClick={() => (onClose(), void openSettings("tools"))} className="action-text flex items-center gap-1.5 self-start rounded px-1 text-[11px] text-slate-400">
          <Settings className="size-3" />
          {t("Set up accounts…")}
        </button>
      </section>
      <section className="flex flex-col gap-1.5">
        <h3 className={HEAD}>{t("First prompt")}</h3>
        {initialText === undefined && (
          <div role="radiogroup" aria-label={t("First prompt")} className="flex max-h-[180px] flex-col overflow-y-auto rounded-md border border-line">
            <PromptRow on={from === NONE} onClick={() => pick(NONE)} name={t("None")} about={t("the session waits for your prompt")} />
            {prompts?.map((p) => {
              const by = marks.of(p.by ?? null);
              return <PromptRow key={p.name} on={from === p.name} onClick={() => pick(p.name)} name={p.name} about={p.preview} badge={by ? <SessionBadge mark={by} /> : undefined} age={since(p.modified, now)} />;
            })}
            <PromptRow on={from === OWN} onClick={() => pick(OWN)} name={t("Own text…")} />
          </div>
        )}
        {from !== NONE && (
          <textarea
            ref={area}
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={from === OWN ? 3 : 4}
            placeholder={t("What the session should do")}
            className="selectable resize-y rounded-md border border-line bg-base px-2 py-1.5 text-[12px] text-slate-100 outline-none placeholder:text-slate-500 focus:border-ai"
          />
        )}
      </section>
      {/* Not connected: it starts and runs all the same, but CodeDeck sees nothing of it. Said, with the way to
          change it; not forbidden (freedom before procedure, docs/ARBEITSMODI.md 10.14) */}
      {chosen && !chosen.connected && (
        <p className="rounded-md border border-changed/40 px-2 py-1.5 text-[11px] text-slate-300">
          {t("{account} does not report to CodeDeck: the session starts and runs in tmux, but here it shows no state, questions or changes, and gets no start rules.", { account: chosen.name })}{" "}
          <button type="button" onClick={() => (onClose(), void openSettings("tools"))} className="action-text ml-1 rounded px-0.5 text-changed">
            {t("Connect…")}
          </button>
        </p>
      )}
      <div className="flex items-center gap-2">
        {reading && (
          <label className="flex cursor-pointer items-center gap-1.5 text-slate-300" title={t("It may read the project, but not change files: for questions, reviews and plans")}>
            <input type="checkbox" checked={readOnly} onChange={(e) => setReadOnly(e.target.checked)} className="accent-[var(--color-ai)]" />
            {t("Only reading")}
          </label>
        )}
        {blocked !== null && <span className="text-[11px] text-problem">{t("Used up until {time}", { time: resetAt(blocked, now, LOCALE) })}</span>}
        <span className="flex-1" />
        <button type="button" onClick={onClose} className="rounded px-2 py-1 text-slate-400 hover:text-slate-100">
          {t("Cancel")}
        </button>
        <button
          type="button"
          disabled={busy || blocked !== null}
          onClick={go}
          title={t("Also: Enter, in the text Ctrl+Enter")}
          className="flex items-center gap-1.5 rounded-md bg-brand-fill px-2.5 py-1 font-medium text-on-accent hover:bg-brand-fill-hover disabled:opacity-50"
        >
          {busy ? <Loader className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
          {chosen && !chosen.connected ? t("Start unconnected") : inDeck ? t("Start in the deck") : t("Start remote")}
        </button>
      </div>
    </div>
  );
  return anchor ? createPortal(field, document.body) : field;
}

/** The field's width in px, as in its class: to keep it inside the window when it floats. */
const FIELD_WIDTH = 440;
const HEAD = "text-[10.5px] font-semibold tracking-[0.08em] text-slate-500 uppercase";
// The first prompt's choices besides the prepared ones (a prompt's name never starts with a NUL)
const NONE = "\u0000none";
const OWN = "\u0000own";

function PlaceTile({ on, disabled = false, onClick, icon, name, tag, about, title }: { on: boolean; disabled?: boolean; onClick: () => void; icon: React.ReactNode; name: string; tag?: string; about: string; title: string }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      disabled={disabled}
      title={title}
      onClick={onClick}
      className={`flex flex-col gap-0.5 rounded-lg border px-2.5 py-2 text-left disabled:cursor-not-allowed disabled:opacity-50 ${on ? "border-ai bg-ai/10" : "border-line hover:border-slate-500"}`}
    >
      <span className="flex items-center gap-1.5 font-semibold text-slate-100">
        {icon}
        {name}
        {tag && <span className="ml-auto rounded border border-line px-1 text-[10px] font-normal text-slate-400">{tag}</span>}
      </span>
      <span className="text-[11px] leading-snug text-slate-400">{about}</span>
    </button>
  );
}

function PromptRow({ on, onClick, name, about, badge, age }: { on: boolean; onClick: () => void; name: string; about?: string; badge?: React.ReactNode; age?: string }) {
  return (
    <button type="button" role="radio" aria-checked={on} onClick={onClick} className={`flex items-center gap-2 border-t border-line px-2.5 py-1.5 text-left first:border-t-0 ${on ? "bg-ai/10" : "hover:bg-overlay-hover/60"}`}>
      <span className={`size-2.5 shrink-0 rounded-full border-[1.5px] ${on ? "border-ai bg-ai shadow-[inset_0_0_0_2px_var(--color-raised)]" : "border-slate-500"}`} />
      <span className={`shrink-0 ${on ? "text-slate-100" : "text-slate-200"}`}>{name}</span>
      {about && <span className="min-w-0 flex-1 truncate text-[11px] text-slate-500">{about}</span>}
      {!about && <span className="flex-1" />}
      {badge}
      {age && <span className="shrink-0 text-[11px] text-slate-500">{age}</span>}
    </button>
  );
}

/** How an account stands, in a few characters: not connected, used up until …, else its tightest limit as a bar. */
function AccountState({ account: a, standing: s, now, small = false }: { account: Account; standing: Standing; now: number; small?: boolean }) {
  if (!a.connected) return <span className="shrink-0 text-[11px] text-changed">{t("not connected")}</span>;
  if (s.blocked !== null) return <span className="shrink-0 text-[11px] text-problem">{t("used up until {time}", { time: resetAt(s.blocked, now, LOCALE) })}</span>;
  const top = [...s.limits].sort((x, y) => y.window.used - x.window.used)[0];
  if (!top) return null;
  const used = Math.round(top.window.used);
  return (
    <span title={`${top.label}: ${used} %`} className="flex shrink-0 items-center gap-1.5 text-[11px] text-slate-400 tabular-nums">
      <span className={`h-1 overflow-hidden rounded-full bg-line ${small ? "w-7" : "w-10"}`}>
        <span className={`block h-full ${STANDING_FILL[worst([top])]}`} style={{ width: `${Math.min(100, used)}%` }} />
      </span>
      {/* A fixed width for "100 %": the bars of all accounts stand one under the other */}
      {!small && <span className="w-[4.5ch] text-right">{used} %</span>}
    </span>
  );
}
