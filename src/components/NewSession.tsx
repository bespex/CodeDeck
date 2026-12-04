// Starting a new session (U13.0, user 2026-11-30): at the left of the line under the session column's header,
// and from a prepared prompt's card (`useStarter`, `StartField` with the prompt's text).
// A click on the button starts at once with the account it shows; ▾ opens the start field: the account (with
// its usage and state), a first prompt (a prepared one or free text) and "only reading". There is no main
// account of a project: the account chosen last is remembered as the next one's default.

import { ChevronDown, Loader, Plus, Settings } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { openSettings, promptRead, setProject, startSession, type Account, type AssistantState, type ProjectInfo } from "../backend";
import { useAccounts } from "../accounts";
import { useNow } from "../attention";
import { LOCALE, t } from "../i18n";
import { useProjectAccount, useProjectLook } from "../projectLook";
import { usePreparedPrompts } from "../prompts";
import { blockedUntil, limitsOf, resetAt, STANDING_FILL, worst, type Limit } from "../usage";
import { usePopover } from "./ProjectHeader";
import { AccountMark } from "./ProjectMark";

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
  /** Starts a session; the tmux session it runs in (null: one runs there already). */
  const start = async (account: Account | null, prompt?: string, readOnly?: boolean): Promise<string | null> => {
    if (!project || busy) return null;
    setBusy(true);
    try {
      // Remembered first: the backend starts with the project's account
      if (account && account.dir !== remembered?.dir) await setProject(project.path, "account", account.dir);
      return await startSession(project.path, true, prompt, readOnly);
    } finally {
      setBusy(false);
    }
  };
  const canReadOnly = (a: Account | null) => !!tools.find((h) => h.id === (a?.harness ?? tools[0]?.id))?.capabilities.readOnly;
  // The backend knows: the project's tool starts sessions, and tmux is there (the bell says what lacks)
  return { can: assistant.canStart && !!project, accounts, offered, fallback, switched, standing, start, busy, canReadOnly, now };
}
export type Starter = ReturnType<typeof useStarter>;

export function NewSession({ project, assistant }: { project: ProjectInfo | null; assistant: AssistantState }) {
  const field = usePopover<HTMLDivElement>();
  const starter = useStarter(project, assistant);
  const { offered, fallback, switched, busy } = starter;
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => setNote(null), 6000);
    return () => clearTimeout(timer);
  }, [note]);
  const start = async (account: Account | null, prompt?: string, readOnly?: boolean) => {
    try {
      const name = await starter.start(account, prompt, readOnly);
      field.setOpen(false);
      setNote(name ? t("Started in tmux {name}", { name }) : t("A session runs there already"));
    } catch (e) {
      setNote(String(e));
    }
  };
  if (!assistant.canStart) return null;
  const title = !offered
    ? t("Start a new conversation")
    : switched
      ? t("{account} has little left: starts with {other}", { account: fallback!.name, other: offered.name })
      : t("Start a new conversation with {account}", { account: offered.name });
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
          <span className="shrink-0">{t("New session")}</span>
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
          title={t("Choose the account, a first prompt, only reading")}
          onClick={() => field.setOpen(!field.open)}
          className="flex h-full items-center rounded-r-md border-l border-line px-1.5 text-slate-500 hover:bg-raised hover:text-slate-100"
        >
          <ChevronDown className="size-3" />
        </button>
      </div>
      {field.open && <StartField starter={starter} onStart={(a, p, r) => void start(a, p, r)} onClose={() => field.setOpen(false)} />}
      {note && !field.open && <p className="selectable surface-overlay absolute top-full left-1.5 z-30 mt-1 max-w-[340px] rounded-md px-2.5 py-1.5 text-[12px] text-slate-200">{note}</p>}
    </div>
  );
}

/** The start field under the button: account, first prompt, only reading; Enter (Ctrl+Enter in the text) starts. */
export function StartField({ starter, initialText, below = true, onStart, onClose }: { starter: Starter; initialText?: string; below?: boolean; onStart: (account: Account | null, prompt: string, readOnly: boolean) => void; onClose: () => void }) {
  const { accounts, offered: first, canReadOnly, standing, busy, now } = starter;
  const [chosen, setChosen] = useState<Account | null>(first);
  const [text, setText] = useState(initialText ?? "");
  useEffect(() => {
    if (initialText !== undefined) setText(initialText);
  }, [initialText]);
  const [from, setFrom] = useState("");
  const [readOnly, setReadOnly] = useState(false);
  // Only those ready to start; given with the field (a card's own): no choice
  const prompts = usePreparedPrompts().prompts?.filter((p) => !p.started);
  const area = useRef<HTMLTextAreaElement>(null);
  const pick = (name: string) => {
    setFrom(name);
    if (!name) return setText("");
    promptRead(name)
      .then((body) => setText(body))
      .catch(() => setText(""));
  };
  const blocked = chosen ? standing(chosen).blocked : null;
  // Only where the chosen account's tool can start that way
  const reading = canReadOnly(chosen);
  const go = () => !busy && blocked === null && onStart(chosen, text, reading && readOnly);
  return (
    <div
      role="dialog"
      aria-label={t("New session")}
      onKeyDown={(e) => {
        if (e.key !== "Enter") return;
        // In the text a plain Enter is a new line
        if (e.target === area.current && !(e.ctrlKey || e.metaKey)) return;
        e.preventDefault();
        go();
      }}
      className={`surface-overlay absolute left-1.5 z-30 flex w-[min(360px,calc(100%-12px))] flex-col gap-2.5 rounded-lg p-2.5 text-[12px] whitespace-normal ${below ? "top-full mt-1" : "bottom-full mb-1"}`}
    >
      <section className="flex flex-col gap-0.5">
        <h3 className="px-1 text-[11px] text-slate-500">{t("Account")}</h3>
        {accounts.map((a) => {
          const s = standing(a);
          const on = chosen?.dir === a.dir;
          return (
            <label key={a.dir} title={a.dir} className={`flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 ${on ? "bg-overlay-hover" : "hover:bg-overlay-hover/60"}`}>
              <input type="radio" name="new-session-account" checked={on} onChange={() => setChosen(a)} className="accent-[var(--color-ai)]" />
              <AccountMark account={a} size={16} />
              <span className="min-w-0 flex-1 truncate text-slate-100">{a.name}</span>
              <AccountState account={a} standing={s} now={now} />
            </label>
          );
        })}
        {accounts.length === 0 && <p className="px-1 text-slate-400">{t("No account set up yet: the tool starts with its own configuration.")}</p>}
        <button type="button" onClick={() => (onClose(), void openSettings("tools"))} className="action-text mt-0.5 flex items-center gap-1.5 self-start rounded px-1 text-[11px] text-slate-400">
          <Settings className="size-3" />
          {t("Set up accounts…")}
        </button>
      </section>
      <section className="flex flex-col gap-1">
        <div className="flex items-center gap-2 px-1">
          <h3 className="flex-1 text-[11px] text-slate-500">{t("First prompt (optional)")}</h3>
          {initialText === undefined && !!prompts?.length && (
            <select value={from} onChange={(e) => pick(e.target.value)} className="max-w-[60%] rounded border border-line bg-base px-1 py-0.5 text-[11px] text-slate-200 outline-none focus:border-ai">
              <option value="">{t("Prepared prompt…")}</option>
              {prompts.map((p) => (
                <option key={p.name} value={p.name}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
        </div>
        <textarea
          ref={area}
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={3}
          placeholder={t("Empty: the session waits for your prompt")}
          className="selectable resize-y rounded-md border border-line bg-base px-2 py-1.5 text-[12px] text-slate-100 outline-none placeholder:text-slate-500 focus:border-ai"
        />
      </section>
      {reading && (
        <label className="flex cursor-pointer items-center gap-2 px-1 text-slate-300" title={t("It may read the project, but not change files: for questions, reviews and plans")}>
          <input type="checkbox" checked={readOnly} onChange={(e) => setReadOnly(e.target.checked)} className="accent-[var(--color-ai)]" />
          {t("Only reading")}
        </label>
      )}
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
      <div className="flex items-center justify-end gap-2">
        {blocked !== null && <span className="mr-auto text-[11px] text-problem">{t("Used up until {time}", { time: resetAt(blocked, now, LOCALE) })}</span>}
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
          {chosen && !chosen.connected ? t("Start unconnected") : t("Start session")}
        </button>
      </div>
    </div>
  );
}

/** How an account stands, in a few characters: not connected, used up until …, else its tightest limit as a bar. */
function AccountState({ account: a, standing: s, now }: { account: Account; standing: Standing; now: number }) {
  if (!a.connected) return <span className="shrink-0 text-[11px] text-changed">{t("not connected")}</span>;
  if (s.blocked !== null) return <span className="shrink-0 text-[11px] text-problem">{t("used up until {time}", { time: resetAt(s.blocked, now, LOCALE) })}</span>;
  const top = [...s.limits].sort((x, y) => y.window.used - x.window.used)[0];
  if (!top) return null;
  const used = Math.round(top.window.used);
  return (
    <span title={`${top.label}: ${used} %`} className="flex shrink-0 items-center gap-1.5 text-[11px] text-slate-400 tabular-nums">
      <span className="h-1 w-10 overflow-hidden rounded-full bg-line">
        <span className={`block h-full ${STANDING_FILL[worst([top])]}`} style={{ width: `${Math.min(100, used)}%` }} />
      </span>
      {/* A fixed width for "100 %": the bars of all accounts stand one under the other */}
      <span className="w-[4.5ch] text-right">{used} %</span>
    </span>
  );
}
