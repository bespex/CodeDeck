// Starting a new session (U13.0, user 2026-11-30; two buttons since 2026-12-18, `.scratch/start-zwei-knoepfe`):
// at the left of the line under the session column's header there is one button per place, "in the deck"
// and "remote" (in tmux, reachable from its terminal, the desktop app and the browser). A click starts at
// once with the account chosen last at that place; ▾ opens that place's start field, which shows only
// what counts there. A prepared prompt's card starts at the place chosen last, its field can switch.
// There is no main account of a project: the account chosen last at a place is that place's default.

import { ChevronDown, Loader, MessagesSquare, RadioTower, Settings } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { awaitSessionStart, bindAwaitedTmux, offeredTo, setDeckSettings, startsInDeck, useDeckSettings, type OpensAfter } from "../talk";
import { splitModels } from "../talkModel";
import { openSession, openSettings, pendingSession, pendingSessions, promptRead, setProject, startSession, type Account, type AssistantState, type ProjectInfo } from "../backend";
import { useAccounts } from "../accounts";
import { useNow } from "../attention";
import { LOCALE, since, t } from "../i18n";
import { useProjectAccount, useProjectLook } from "../projectLook";
import { usePreparedPrompts } from "../prompts";
import { blockedUntil, isTight, limitName, limitsOf, resetAt, STANDING_FILL, worst, type Limit } from "../usage";
import { usePopover } from "./ProjectHeader";
import { AccountMark } from "./ProjectMark";
import { store } from "../store";
import { useSessionMarks } from "../assistant";
import { SessionBadge } from "./SessionBadge";
import { modelWords, modeWords } from "./views/conversation/Composer";

// Asked from elsewhere (the Conversation tab explains how to start a session there): the deck's start field opens
const fieldWanted = store(0);

/** Opens the start field of a new session in the deck, as its ▾ does. */
export const openStartField = () => fieldWanted.set((n) => n + 1);

/** From this share of a limit on, the button offers another account (as the relay does, docs/ARBEITSMODI.md 4). */
const TIGHT = 90;

/** The sign of each place, everywhere a place is named: the deck, and remote (reachable from anywhere). */
export const DeckSign = MessagesSquare;
export const RemoteSign = RadioTower;

interface Standing {
  limits: Limit[];
  /** Its limit is used up until then (Unix ms) */
  blocked: number | null;
  tight: boolean;
}

// The account chosen last at each place, per project and computer
const placeKey = (project: string, deck: boolean) => `codedeck.startAccount.${deck ? "deck" : "remote"}:${project}`;

/**
 * How a session starts here, for the buttons and for the cards of prepared prompts: the accounts, the one
 * offered at a place (the one chosen last there, another when its limit is nearly used up), and `start`,
 * which remembers the account and gives the tmux session it started in.
 */
export function useStarter(project: ProjectInfo | null, assistant: AssistantState) {
  const now = useNow();
  const look = useProjectLook(project?.path);
  const remembered = useProjectAccount(assistant, look).account;
  // Accounts of tools CodeDeck can start; a backup is no account to work in
  const tools = assistant.harnesses.filter((h) => h.capabilities.launch);
  const all = useAccounts();
  const accounts = useMemo(() => all.filter((a) => a.kind !== "backup" && tools.some((h) => h.id === a.harness)), [all, tools]);
  // With the `model` it will start with, only the limits of that model's group count (an account whose
  // tool has groups of models); without one, only when every group is tight/blocked
  const standing = (a: Account, model?: string | null): Standing => {
    const usage = assistant.usage.find((u) => u.account === a.dir);
    const limits = limitsOf(usage, now, model);
    return { limits, blocked: blockedUntil(assistant.usage, a.dir, now, model), tight: isTight(usage, now, model, TIGHT) };
  };
  const [busy, setBusy] = useState(false);
  const settings = useDeckSettings();
  const toolOf = (a: Account | null) => tools.find((h) => h.id === (a?.harness ?? tools[0]?.id));
  // The model an account would start with (account's configured default model first; for in-deck
  // sessions falling back to the tool's last choice, default, or first offered model)
  const defaultModelChoiceOf = (a: Account, deck: boolean): { id: string; label: string; standard: boolean } | null => {
    const h = toolOf(a)?.id;
    if (!h) return null;
    const allModels = offeredTo(settings, h, a.dir)?.models ?? [];
    if (a.defaultModel) {
      const found = allModels.find((m) => m.id === a.defaultModel);
      return { id: a.defaultModel, label: found?.label ?? a.defaultModel, standard: false };
    }
    if (!deck) return null;
    const saved = settings.models?.[h] ?? null;
    const list = allModels.filter((m) => !m.more || m.id === saved);
    const chosen = list.find((m) => m.id === saved) ?? list.find((m) => m.standard) ?? list[0] ?? null;
    return chosen ? { id: chosen.id, label: chosen.label, standard: !!chosen.standard } : saved ? { id: saved, label: saved, standard: false } : null;
  };
  const modelOf = (a: Account, deck: boolean): string | null => {
    const c = defaultModelChoiceOf(a, deck);
    return c ? `${c.id} ${c.label}` : null;
  };
  // Whether a session of this account can be led from the deck (and that is not switched off for its tool)
  const canConverse = (a: Account | null) => !!toolOf(a)?.capabilities.converse && !settings.off.includes(toolOf(a)?.id ?? "");
  const deckable = accounts.filter((a) => canConverse(a));
  const deckPossible = deckable.length > 0 || (accounts.length === 0 && canConverse(null));
  const roomy = (a: Account, deck: boolean) => {
    const s = standing(a, modelOf(a, deck));
    return a.connected && !s.tight && s.blocked === null;
  };
  // What a click at a place starts with: the account chosen last there, unless its limit is (nearly) used
  // up and another connected one has room. It says so, it does not switch in silence
  const offerIn = (deck: boolean) => {
    const list = deck ? deckable : accounts;
    const kept = project ? localStorage.getItem(placeKey(project.path, deck)) : null;
    const fallback = list.find((a) => a.dir === kept) ?? list.find((a) => a.dir === remembered?.dir) ?? list[0] ?? null;
    const offered = fallback && !roomy(fallback, deck) ? (list.find((a) => a.dir !== fallback.dir && roomy(a, deck)) ?? fallback) : fallback;
    return { offered, fallback, switched: !!offered && !!fallback && offered.dir !== fallback.dir };
  };
  // The place chosen last: where a prepared prompt starts with one click
  const lastDeck = settings.start && deckPossible;
  const { offered, fallback, switched } = offerIn(lastDeck);
  /** Starts a session; the tmux session it runs in (null: one runs there already). `deck`: the place;
   *  without it the place chosen last. A remote one then opens where the user chose (`say` tells what
   *  went wrong there, maybe later). */
  const start = async (account: Account | null, prompt?: string, readOnly?: boolean, deck?: boolean, model?: string | null, say?: (note: string) => void): Promise<string | null> => {
    if (!project || busy) return null;
    setBusy(true);
    try {
      // Remembered first: the backend starts with the project's account
      if (account && account.dir !== remembered?.dir) await setProject(project.path, "account", account.dir);
      // The place given, not a setting read back: that may still be the one before (user, 2026-12-18:
      // started "In the deck", ran in a terminal)
      const inDeck = deck === undefined ? startsInDeck(toolOf(account)?.id ?? "", canConverse(account)) : deck && canConverse(account);
      if (account) localStorage.setItem(placeKey(project.path, inDeck), account.dir);
      if (settings.start !== inDeck) setDeckSettings({ start: inDeck });
      awaitSessionStart(
        inDeck ? "deck" : "remote",
        assistant.sessions.map((s) => s.id),
      );
      // When the caller did not specify a model (quick-start button or prepared prompt), use the
      // account's configured default model (for both deck and remote) or the deck's remembered one
      const resolvedModel =
        model !== undefined
          ? model
          : account
            ? (() => {
                const c = defaultModelChoiceOf(account, inDeck);
                return c && !c.standard ? c.id : null;
              })()
            : null;
      const name = await startSession(project.path, true, prompt, readOnly, inDeck, resolvedModel);
      if (name) bindAwaitedTmux(name);
      if (name && !inDeck) {
        const after = settings.after === "desktop" && !toolOf(account)?.capabilities.desktop ? "terminal" : settings.after;
        void opensAfter(project.path, name, after).then((note) => note && say?.(note));
      }
      return name;
    } finally {
      setBusy(false);
    }
  };
  const canReadOnly = (a: Account | null) => !!toolOf(a)?.capabilities.readOnly;
  // The backend knows: the project's tool starts sessions, and tmux is there (the bell says what lacks)
  return { can: assistant.canStart && !!project, accounts, deckable, deckPossible, offerIn, lastDeck, offered, fallback, switched, standing, modelOf, defaultModelChoiceOf, start, busy, canReadOnly, canConverse, toolOf, now };
}
export type Starter = ReturnType<typeof useStarter>;

/** After a remote start: its terminal at once, or the desktop app as soon as the session is reachable
 *  there (it tells its link only once it runs). What went wrong, if anything. */
async function opensAfter(project: string, name: string, after: OpensAfter): Promise<string | null> {
  if (after === "terminal") return pendingSession(project, name, false).then(() => null, (e) => String(e));
  if (after !== "desktop") return null;
  const id = (await pendingSessions(project).catch(() => [])).find((p) => p.name === name)?.id;
  if (!id) return null;
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 3000));
    try {
      await openSession(project, id, "desktop");
      return null;
    } catch {
      // Not reachable there yet: it has not reported, or not told its link
    }
  }
  return t("The desktop app cannot open it yet: open it from its card once it is reachable.");
}

export function NewSession({ project, assistant }: { project: ProjectInfo | null; assistant: AssistantState }) {
  const starter = useStarter(project, assistant);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => setNote(null), 6000);
    return () => clearTimeout(timer);
  }, [note]);
  if (!assistant.canStart) return null;
  const start = async (account: Account | null, prompt: string | undefined, readOnly: boolean | undefined, deck: boolean, model?: string | null) => {
    try {
      const name = await starter.start(account, prompt, readOnly, deck, model, setNote);
      // One in the deck shows itself: its conversation opens
      if (name && deck && starter.canConverse(account)) setNote(null);
      else setNote(name ? t("Started in tmux {name}", { name }) : t("A session runs there already"));
      return true;
    } catch (e) {
      setNote(String(e));
      return false;
    }
  };
  return (
    <div className="flex min-w-0 items-center gap-1.5">
      {starter.deckPossible && (
        <span className="hidden shrink-0 text-[10.5px] font-semibold tracking-[0.06em] text-slate-500 uppercase @[18rem]/aline:inline">
          {t("New:")}
        </span>
      )}
      {starter.deckPossible && <StartButton deck starter={starter} project={project} onStart={start} />}
      <StartButton deck={false} solo={!starter.deckPossible} starter={starter} project={project} onStart={start} />
      {note && <p className="selectable surface-overlay absolute top-full left-1.5 z-30 mt-1 max-w-[340px] rounded-md px-2.5 py-1.5 text-[12px] text-slate-200">{note}</p>}
    </div>
  );
}

/** One place's button: a click starts at once, ▾ opens the place's start field. */
function StartButton({ deck, solo = false, starter, project, onStart }: { deck: boolean; solo?: boolean; starter: Starter; project: ProjectInfo | null; onStart: (account: Account | null, prompt: string | undefined, readOnly: boolean | undefined, deck: boolean, model?: string | null) => Promise<boolean> }) {
  const field = usePopover<HTMLDivElement>();
  const { offered, fallback, switched } = starter.offerIn(deck);
  const [mine, setMine] = useState(false);
  const wanted = fieldWanted.use();
  useEffect(() => {
    // Asked for the deck's field; without the deck, the remote one is all there is
    if (wanted > 0 && (deck || !starter.deckPossible)) field.setOpen(true);
  }, [wanted]);
  const go = async (account: Account | null, prompt?: string, readOnly?: boolean, model?: string | null) => {
    setMine(true);
    const ok = await onStart(account, prompt, readOnly, deck, model).finally(() => setMine(false));
    if (ok) field.setOpen(false);
  };
  const Sign = deck ? DeckSign : RemoteSign;
  const where = deck ? t("in the deck") : t("remote");
  const label = deck ? t("In the deck") : solo ? t("New session") : t("Remote");
  const title = !offered
    ? t("New session {where}", { where })
    : switched
      ? t("{account} has little left: starts with {other}", { account: fallback!.name, other: offered.name }) + ` · ${where}`
      : t("New session {where} with {account}", { where, account: offered.name });
  return (
    <div ref={field.ref} className="flex min-w-0 items-center">
      <div className={`flex h-[26px] min-w-0 items-center overflow-hidden rounded-md border border-line bg-raised/45 ${field.open ? "bg-raised" : ""}`}>
        {/* Each button names its way of AI integration directly ("In the deck" vs "Remote"), with its icon
            in the AI colour and the account mark beside it — both ways share the same calm button style */}
        <button
          type="button"
          disabled={!project || starter.busy}
          title={title}
          onClick={() => void go(offered)}
          className="flex h-full min-w-0 items-center gap-1.5 px-2 text-[12px] font-medium text-slate-200 hover:bg-raised hover:text-slate-100 disabled:opacity-60"
        >
          {mine ? <Loader className="size-3.5 shrink-0 animate-spin text-ai" /> : <Sign className="size-3.5 shrink-0 text-ai" />}
          <span className="truncate">{label}</span>
          {offered && (
            <span title={offered.name} className={`flex shrink-0 rounded ${switched ? "ring-1 ring-changed" : ""}`}>
              <AccountMark account={offered} size={12} />
            </span>
          )}
        </button>
        <button
          type="button"
          disabled={!project}
          aria-haspopup="dialog"
          aria-expanded={field.open}
          title={deck ? t("New session in the deck: account, mode, model and a first prompt") : t("New remote session: account, what opens, and a first prompt")}
          onClick={() => field.setOpen(!field.open)}
          className="flex h-full items-center border-l border-line px-1.5 text-slate-500 hover:bg-raised hover:text-slate-100"
        >
          <ChevronDown className="size-3" />
        </button>
      </div>
      {field.open && <StartField starter={starter} deck={deck} onStart={(a, p, r, _d, m) => void go(a, p, r, m)} onClose={() => field.setOpen(false)} />}
    </div>
  );
}

/** The start field of a place (`.scratch/start-zwei-knoepfe`): in the deck the accounts that can run there,
 *  mode and model; remote all accounts and what opens afterwards; both a first prompt (none, a prepared one
 *  or own text) and only reading. `switchable` (a prepared prompt's card): the place can be changed at its
 *  top. Enter (Ctrl+Enter in the text) starts; Esc or a click beside it closes it. */
export function StartField({ starter, deck: given, switchable = false, initialText, below = true, anchor, onStart, onClose }: { starter: Starter; deck: boolean; switchable?: boolean; initialText?: string; below?: boolean; anchor?: HTMLElement | null; onStart: (account: Account | null, prompt: string, readOnly: boolean, deck: boolean, model: string | null) => void; onClose: () => void }) {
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
  const { accounts, deckable, deckPossible, offerIn, canReadOnly, toolOf, standing, busy, now } = starter;
  const marks = useSessionMarks();
  const settings = useDeckSettings();
  const [chosenDeck, setChosenDeck] = useState(given);
  const inDeck = chosenDeck && deckPossible;
  // Only the accounts that can run at this place (user, 2026-12-18: the others are not offered at all)
  const shownAccounts = inDeck ? deckable : accounts;
  const [picked, setPicked] = useState<Account | null>(null);
  const chosen = picked && shownAccounts.some((a) => a.dir === picked.dir) ? picked : offerIn(inDeck).offered;
  const tool = toolOf(chosen);
  const harness = tool?.id ?? "";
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
  // In the deck: mode and model as the tool offered them in its last conversation (it tells them only once it runs).
  // An account's configured `defaultModel` takes precedence and preselects the model for that account;
  // picking another model in the start field overrides it for this session only.
  const known = offeredTo(settings, harness, chosen?.dir);
  const mode = settings.modes[harness] ?? null;
  const accountDefault = chosen?.defaultModel ?? null;
  const [pickedModel, setPickedModel] = useState<string | null>(null);
  const [showAllModels, setShowAllModels] = useState(false);
  useEffect(() => {
    setPickedModel(null);
    setShowAllModels(false);
  }, [chosen?.dir]);
  const activeModelId = pickedModel ?? accountDefault ?? settings.models?.[harness] ?? null;
  const modes = known?.modes.filter((m) => !m.more || m.id === mode) ?? [];
  const allKnownModels = known?.models ?? [];
  const modelSplit = splitModels(allKnownModels, settings.favorites?.[harness], activeModelId);
  const models = showAllModels ? allKnownModels : modelSplit.primary;
  const chosenModel =
    allKnownModels.find((m) => m.id === activeModelId) ??
    (activeModelId ? { id: activeModelId, label: activeModelId, more: false, standard: false } : null) ??
    modelSplit.primary.find((m) => m.standard) ??
    modelSplit.primary[0] ??
    null;
  const desktop = !!tool?.capabilities.desktop;
  const after: OpensAfter = settings.after === "desktop" && !desktop ? "terminal" : settings.after;
  const modelOf = (a: Account) =>
    inDeck && chosen && a.dir === chosen.dir && chosenModel ? `${chosenModel.id} ${chosenModel.label}` : starter.modelOf(a, inDeck);
  const blocked = chosen ? standing(chosen, modelOf(chosen)).blocked : null;
  const reading = canReadOnly(chosen);
  // A used up limit only warns: the figure may be stale (it is as fresh as the last report of a session of that
  // account), and the tool itself says whether it can work (user, 2026-12-20).
  // Empty string tells the backend to use the tool's own default even when the account has a `defaultModel`.
  const go = () => {
    if (busy) return;
    const startModel = inDeck ? (chosenModel ? (chosenModel.standard ? "" : chosenModel.id) : null) : accountDefault;
    onStart(chosen, from === NONE ? "" : text, reading && readOnly, inDeck, startModel);
  };
  const Sign = inDeck ? DeckSign : RemoteSign;
  const field = (
    <div
      role="dialog"
      aria-label={inDeck ? t("New session in the deck") : t("New remote session")}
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
      className={`surface-overlay z-30 flex w-[440px] max-w-[calc(100vw-24px)] flex-col gap-3 rounded-lg border-t-2 p-3 text-[12px] whitespace-normal ${inDeck ? "border-t-ai" : "border-t-slate-400"} ${anchor ? "z-50" : `absolute left-1.5 ${below ? "top-full mt-1" : "bottom-full mb-1"}`}`}
    >
      <header className="flex flex-col gap-0.5">
        <span className="flex items-center gap-2">
          <Sign className={`size-4 shrink-0 ${inDeck ? "text-ai" : "text-slate-300"}`} />
          <b className="text-[13px] font-semibold text-slate-100">{inDeck ? t("New session in the deck") : t("New remote session")}</b>
          {inDeck && (
            <span title={t("Unofficial: it uses the tool's interface for programs, which the tool does not document and may change.")} className="rounded border border-line px-1 text-[10px] text-slate-400">
              {t("unofficial")}
            </span>
          )}
          {switchable && deckPossible && (
            <span role="radiogroup" aria-label={t("Where it runs")} className="ml-auto flex overflow-hidden rounded-md border border-line">
              <Segment on={inDeck} onClick={() => setChosenDeck(true)} title={t("In the deck")}>
                <DeckSign className="size-3.5 text-ai" />
              </Segment>
              <Segment on={!inDeck} onClick={() => setChosenDeck(false)} title={t("Remote")}>
                <RemoteSign className="size-3.5" />
              </Segment>
            </span>
          )}
        </span>
        <span className="text-slate-400">{inDeck ? t("You write in the Conversation tab, also from your phone (web access).") : t("Runs in tmux with Remote Control: you write in its terminal, the desktop app or the browser, also on the go.")}</span>
      </header>
      <section className="flex flex-col gap-1.5">
        <h3 className={HEAD}>{t("Account")}</h3>
        <div role="radiogroup" aria-label={t("Account")} className="flex flex-wrap gap-1.5">
          {shownAccounts.map((a) => {
            const on = chosen?.dir === a.dir;
            return (
              <button
                key={a.dir}
                type="button"
                role="radio"
                aria-checked={on}
                title={a.dir}
                onClick={() => setPicked(a)}
                className={`flex items-center gap-1.5 rounded-full border py-0.5 pr-2.5 pl-1.5 ${on ? "border-ai bg-ai/10 text-slate-100" : "border-line text-slate-300 hover:border-slate-500"}`}
              >
                <AccountMark account={a} size={14} />
                <span className="max-w-[16ch] truncate">{a.name}</span>
                <AccountState account={a} standing={standing(a, modelOf(a))} now={now} small />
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
      {inDeck && modes.length > 0 && (
        <section className="flex flex-col gap-1.5">
          <h3 className={HEAD}>{t("Mode")}</h3>
          <Segments
            label={t("Mode")}
            value={mode ?? modes.find((m) => m.kind === "ask")?.id ?? null}
            options={modes.map((m) => ({ id: m.id, ...modeWords(m) }))}
            onChoose={(id) => setDeckSettings({ modes: { ...settings.modes, [harness]: id } })}
          />
          <p className="text-[11px] text-slate-500">{t("Also for the next session in the deck, and it can change in the conversation.")}</p>
        </section>
      )}
      {inDeck && models.length > 0 && (
        <section className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className={HEAD}>{t("Model")}</h3>
            {modelSplit.more.length > 0 && (
              <button type="button" onClick={() => setShowAllModels(!showAllModels)} className="action-text text-[11px] text-slate-400">
                {showAllModels ? t("Fewer") : t("More ({n})…", { n: modelSplit.more.length })}
              </button>
            )}
          </div>
          <Segments
            label={t("Model")}
            value={chosenModel?.id ?? null}
            options={models.map((m) => ({ id: m.id, ...modelWords(m) }))}
            onChoose={(id) => {
              setPickedModel(id);
              if (!accountDefault) setDeckSettings({ models: { ...(settings.models ?? {}), [harness]: id } });
            }}
          />
        </section>
      )}
      {!inDeck && accountDefault && (
        <p className="text-[11px] text-slate-400">
          {t("Default model: {model}", { model: chosen ? (starter.defaultModelChoiceOf(chosen, false)?.label ?? accountDefault) : accountDefault })}
        </p>
      )}
      {!inDeck && (
        <section className="flex flex-col gap-1.5">
          <h3 className={HEAD}>{t("Then open in")}</h3>
          <Segments
            label={t("Then open in")}
            value={after}
            options={[
              { id: "terminal", label: t("Terminal"), about: t("Its terminal opens at once.") },
              ...(desktop ? [{ id: "desktop", label: t("Desktop app"), about: t("Opens in the desktop app as soon as it is reachable there.") }] : []),
              { id: "none", label: t("Nothing"), about: t("It runs in the background; its card leads into it.") },
            ]}
            onChoose={(id) => setDeckSettings({ after: id as OpensAfter })}
          />
        </section>
      )}
      <section className="flex flex-col gap-1.5">
        <h3 className={HEAD}>{t("First prompt")}</h3>
        {initialText === undefined && (
          <div role="radiogroup" aria-label={t("First prompt")} className="flex max-h-[180px] flex-col overflow-y-auto rounded-md border border-line">
            <PromptRow on={from === NONE} onClick={() => pick(NONE)} name={t("None")} about={inDeck ? t("the conversation waits for your prompt") : t("the session waits for your prompt")} />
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
        {blocked !== null && (
          <span className="text-[11px] text-problem" title={t("As last reported by a session of this account; it may have room again. The session starts anyway.")}>
            {t("Used up until {time}", { time: resetAt(blocked, now, LOCALE) })}
          </span>
        )}
        <span className="flex-1" />
        {/* No "Cancel": Esc or a click beside it closes the field, as every panel (user, 2026-12-18) */}
        <button
          type="button"
          disabled={busy}
          onClick={go}
          title={t("Also: Enter, in the text Ctrl+Enter")}
          className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium disabled:opacity-50 ${inDeck ? "bg-ai text-white hover:brightness-110" : "bg-brand-fill text-on-accent hover:bg-brand-fill-hover"}`}
        >
          {busy ? <Loader className="size-3.5 animate-spin" /> : <Sign className="size-3.5" />}
          {chosen && !chosen.connected ? t("Start unconnected") : inDeck ? t("Start in the deck") : t("Start remote")}
        </button>
      </div>
      <p className="border-l-2 border-line pl-2 text-[11px] text-slate-400">
        {inDeck ? t("Its conversation opens in a moment in the Conversation tab. Later: its menu → “Continue remote”.") : starter.canConverse(chosen) ? t("Later: its menu → “Move to the deck”.") : t("Its card leads into it: terminal, desktop app or browser.")}
      </p>
    </div>
  );
  return anchor ? createPortal(field, document.body) : field;
}

/** One choice of a row of choices, as a segment. */
function Segment({ on, onClick, title, children }: { on: boolean; onClick: () => void; title?: string; children: React.ReactNode }) {
  return (
    <button type="button" role="radio" aria-checked={on} title={title} onClick={onClick} className={`flex items-center gap-1 border-l border-line px-2.5 py-1 first:border-l-0 ${on ? "bg-ai/15 text-slate-100" : "text-slate-300 hover:bg-overlay-hover/60"}`}>
      {children}
    </button>
  );
}

/** A row of choices (mode, model, what opens), with what the chosen one means under it. */
function Segments({ label, value, options, onChoose }: { label: string; value: string | null; options: { id: string; label: string; about?: string }[]; onChoose: (id: string) => void }) {
  const chosen = options.find((o) => o.id === value);
  return (
    <>
      <span role="radiogroup" aria-label={label} className="flex flex-wrap self-start overflow-hidden rounded-md border border-line">
        {options.map((o) => (
          <Segment key={o.id} on={o.id === value} title={o.about} onClick={() => onChoose(o.id)}>
            {o.label}
          </Segment>
        ))}
      </span>
      {chosen?.about && <p className="text-[11px] leading-snug text-slate-500">{chosen.about}</p>}
    </>
  );
}

/** The field's width in px, as in its class: to keep it inside the window when it floats. */
const FIELD_WIDTH = 440;
const HEAD = "text-[10.5px] font-semibold tracking-[0.08em] text-slate-500 uppercase";
// The first prompt's choices besides the prepared ones (a prompt's name never starts with a NUL)
const NONE = "\u0000none";
const OWN = "\u0000own";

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
  // When an account has several groups of models and no model is fixed (e.g. remote start), show
  // the bar for the groups that still have room so one exhausted group does not paint the account red
  const blockedGroups = new Set(s.limits.filter((l) => l.group !== null && l.standing === "limit").map((l) => l.group));
  const free = blockedGroups.size ? s.limits.filter((l) => l.group === null || !blockedGroups.has(l.group)) : s.limits;
  const pool = free.length ? free : s.limits;
  const top = [...pool].sort((x, y) => y.window.used - x.window.used)[0];
  if (!top) return null;
  const used = Math.round(top.window.used);
  const tip =
    blockedGroups.size > 0
      ? s.limits.map((l) => `${limitName(l)}: ${Math.round(l.window.used)} %`).join("\n")
      : `${limitName(top)}: ${used} %`;
  return (
    <span title={tip} className="flex shrink-0 items-center gap-1.5 text-[11px] text-slate-400 tabular-nums">
      <span className={`h-1 overflow-hidden rounded-full bg-line ${small ? "w-7" : "w-10"}`}>
        <span className={`block h-full ${STANDING_FILL[worst([top])]}`} style={{ width: `${Math.min(100, used)}%` }} />
      </span>
      {/* A fixed width for "100 %": the bars of all accounts stand one under the other */}
      {!small && <span className="w-[4.5ch] text-right">{used} %</span>}
    </span>
  );
}
