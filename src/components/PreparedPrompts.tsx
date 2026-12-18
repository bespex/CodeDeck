// "Ready to start" at the foot of the session column (user, 2026-12-03): prepared prompts are sessions that
// do not run yet. The column reads as a time line: what runs, what comes next, and folded "Earlier". Each
// prompt is a dashed card, as the "Starting…" row of a session that has not reported: its name, the
// beginning of its text, who wrote it (you here, or a session that laid it into `.scratch/prompts/` as the
// start rules ask), "new" until seen. Three ways, as the place suggests: start a new session with it (▾:
// account, only reading), drag it onto a running session (the text goes to the clipboard and its terminal
// opens: CodeDeck types nothing into a chat), or copy it. Once it went to a session it stands under
// "Earlier" with it and can be made ready again. One prompt at a time opens in its editor right here.

import { useEffect, useRef, useState, type DragEvent } from "react";
import { ChevronDown, ChevronRight, ClipboardCopy, Eraser, Eye, Loader, Pencil, Play, Plus, Trash2, User, X } from "lucide-react";
import { onPromptsChanged, openFile, promptCreate, promptAfterClear, promptRead, promptRename, promptStarted, promptTrash, promptWrite, tokensFor, type Account, type AssistantState, type PreparedPrompt, type ProjectInfo, type Session } from "../backend";
import { PromptEditor } from "./PromptEditor";
import { HoverTools, SignsWithTools, Tool, ToolGap } from "./RowTools";
import { SessionBadge } from "./SessionBadge";
import { AccountMark } from "./ProjectMark";
import { DeckSign, RemoteSign, StartField, useStarter, type Starter } from "./NewSession";
import { usePopover } from "./ProjectHeader";
import { useSessionMarks } from "../assistant";
import { useWantedPrompts } from "../prompts";
import { t } from "../i18n";

/** Saved this long after the last key: no save button to forget. */
const SAVE_AFTER_MS = 600;
/** What a card carries while dragged onto a session: the prompt's name. */
export const PROMPT_DRAG = "application/x-codedeck-prompt";

const copy = (text: string) => navigator.clipboard.writeText(text);
/** The preview as a card reads it: no heading marks, no empty lines between the paragraphs. */
const plain = (text: string) => text.replace(/^#{1,6}\s+/gm, "").replace(/\n\s*\n+/g, "\n").trim();

/** Prompts a session wrote and the user has not looked at yet, per project in this browser store. */
const SEEN_KEY = (project: string) => `codedeck.promptsSeen:${project}`;
function seenOf(project: string | undefined): Record<string, number> {
  if (!project) return {};
  try {
    return JSON.parse(localStorage.getItem(SEEN_KEY(project)) ?? "{}") as Record<string, number>;
  } catch {
    return {};
  }
}
function markSeen(project: string | undefined, p: PreparedPrompt) {
  if (!project) return;
  const seen = seenOf(project);
  if (seen[p.name] === p.modified) return;
  seen[p.name] = p.modified;
  try {
    localStorage.setItem(SEEN_KEY(project), JSON.stringify(seen));
  } catch {
    // Remembering is a convenience only
  }
}

/** A prompt dropped on a session: its text to the clipboard, the session's terminal opens, the prompt goes "Earlier". */
export async function givePrompt(name: string, session: string, open: () => Promise<void>) {
  await copy(await promptRead(name));
  await open();
  await promptStarted(name, { session });
}

/**
 * The area: a heading with the number, the cards, "Prepare a prompt" at the end; only that line while
 * there are none. While a session asks, the cards fold into one line: who asks comes first.
 */
export function ReadyToStart({ prompts, error, reload, open, onOpen, age, project, assistant, asking }: {
  prompts: PreparedPrompt[] | null;
  error: string | null;
  reload: () => void;
  open: string | null;
  onOpen: (name: string | null) => void;
  age: (ms: number) => string;
  project: ProjectInfo | null;
  assistant: AssistantState;
  asking: boolean;
}) {
  const [fresh, setFresh] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [unfolded, setUnfolded] = useState(false);
  const starter = useStarter(project, assistant);
  // Asked for from the Workbench: unfolded even while a session asks, in sight, lit once
  const wanted = useWantedPrompts();
  const handled = useRef(wanted);
  const box = useRef<HTMLDivElement>(null);
  const [lit, setLit] = useState(false);
  useEffect(() => {
    if (wanted === handled.current) return;
    handled.current = wanted;
    setUnfolded(true);
    setLit(true);
    requestAnimationFrame(() => box.current?.scrollIntoView({ block: "nearest" }));
    const timer = setTimeout(() => setLit(false), 2000);
    return () => clearTimeout(timer);
  }, [wanted]);
  const [, setSeenTick] = useState(0);

  // Gone on disk (deleted elsewhere): the editor closes. Only once the list has shown it: right after
  // creating or renaming, the list read before does not know the name yet
  const listed = useRef<string | null>(null);
  useEffect(() => {
    if (!open || !prompts) return;
    if (prompts.some((p) => p.name === open)) listed.current = open;
    else if (listed.current === open) {
      listed.current = null;
      onOpen(null);
    }
  }, [open, prompts, onOpen]);

  const create = async () => {
    try {
      const name = await promptCreate(t("New prompt"));
      setFresh(name);
      onOpen(name);
      setProblem(null);
      reload();
    } catch (e) {
      setProblem(String(e));
    }
  };
  const fail = (e: unknown) => setProblem(String(e));
  const seen = seenOf(project?.path);
  const isNew = (p: PreparedPrompt) => !!p.by && seen[p.name] !== p.modified;
  const see = (p: PreparedPrompt) => {
    markSeen(project?.path, p);
    setSeenTick((n) => n + 1);
  };

  const ready = (prompts ?? []).filter((p) => !p.started && p.name !== open);
  const folded = asking && !unfolded && !open;
  const Fold = folded ? ChevronRight : ChevronDown;

  return (
    <div ref={box} data-tour="prepared" className={`flex flex-col gap-1.5 rounded-md ${lit ? "plan-lit" : ""}`}>
      {(ready.length > 0 || open) && (
        <button
          type="button"
          aria-expanded={!folded}
          onClick={() => setUnfolded(folded)}
          disabled={!asking || !!open}
          title={asking ? t("Folded while a session asks; a click shows them") : undefined}
          className="flex items-center gap-1.5 text-left text-[11px] font-semibold tracking-wider text-slate-500 uppercase enabled:hover:text-slate-300"
        >
          {asking && !open && <Fold className="size-3.5" />}
          {t("Ready to start")}
          {ready.length > 0 && <span className="font-normal tracking-normal normal-case">{ready.length}</span>}
          {folded && ready.some(isNew) && <span className="rounded-full bg-ai/20 px-1.5 text-[10px] font-medium tracking-normal text-ai normal-case">{t("new")}</span>}
        </button>
      )}

      {open && (
        <OpenPrompt
          key={open}
          name={open}
          fresh={fresh === open}
          started={!!prompts?.find((p) => p.name === open)?.started}
          onClose={() => {
            setFresh(null);
            onOpen(null);
          }}
          onRenamed={(name) => {
            setFresh(null);
            onOpen(name);
            reload();
          }}
          onTrashed={() => {
            onOpen(null);
            reload();
          }}
        />
      )}

      {!folded && (
        <ul className="flex flex-col gap-1.5">
          {ready.map((p) => (
            <ReadyCard
              key={p.name}
              prompt={p}
              age={age(p.modified)}
              isNew={isNew(p)}
              starter={starter}
              from={assistant.sessions.find((s) => s.id === p.by)}
              onSeen={() => see(p)}
              onOpen={() => (see(p), onOpen(p.name))}
              onFail={fail}
              onDone={reload}
            />
          ))}
        </ul>
      )}
      {/* Always at the end, where the next one would stand */}
      {!folded && (
        <button
          type="button"
          onClick={create}
          title={t("Prepare a prompt over time: Enter is a new line here, nothing is sent. Start a session with it, or drag it onto one, when it is ready.")}
          className="flex h-7 items-center gap-1.5 self-start rounded-md px-1.5 text-[12px] text-slate-500 hover:bg-raised hover:text-slate-200"
        >
          <Plus className="size-3.5" /> {t("Prepare a prompt")}
        </button>
      )}
      {(problem ?? error) && <p className="selectable text-[12px] text-problem">{problem ?? error}</p>}
    </div>
  );
}

/** One prepared prompt as a session that does not run yet: dashed, draggable onto a session. */
function ReadyCard({ prompt: p, age, isNew, starter, from, onSeen, onOpen, onFail, onDone }: { prompt: PreparedPrompt; age: string; isNew: boolean; starter: Starter; from: Session | undefined; onSeen: () => void; onOpen: () => void; onFail: (e: unknown) => void; onDone: () => void }) {
  // Written by a session that runs in a terminal whose tool takes words at the start of a conversation:
  // it can go on there after `/clear` with this prompt (T124). Not in the deck, which has no `/clear`
  const afterClear = !!from && from.status !== "ended" && from.alive !== false && from.doors[0] !== "deck" && from.capabilities.startRules;
  const waitsForClear = !!p.afterClear;
  const armClear = (on: boolean) => {
    onSeen();
    void promptAfterClear(p.name, on ? from!.id : null).then(onDone, onFail);
  };
  const marks = useSessionMarks();
  const by = marks.of(p.by ?? null);
  const field = usePopover<HTMLDivElement>();
  const [text, setText] = useState<string | undefined>(undefined);
  const [dragging, setDragging] = useState(false);
  const { offered, switched, busy } = starter;
  const start = async (account: Account | null, body?: string, readOnly?: boolean, deck?: boolean, model?: string | null) => {
    try {
      onSeen();
      const tmux = await starter.start(account, body ?? (await promptRead(p.name)), readOnly, deck, model, onFail);
      field.setOpen(false);
      if (tmux) await promptStarted(p.name, { tmux });
      onDone();
    } catch (e) {
      onFail(e);
    }
  };
  const openField = () => {
    if (field.open) return field.setOpen(false);
    void promptRead(p.name)
      .then((body) => {
        setText(body);
        field.setOpen(true);
      })
      .catch(onFail);
  };
  return (
    <li
      draggable
      onDragStart={(e: DragEvent) => {
        e.dataTransfer.setData(PROMPT_DRAG, p.name);
        e.dataTransfer.effectAllowed = "copy";
        setDragging(true);
        onSeen();
      }}
      onDragEnd={() => setDragging(false)}
      title={t("Drag it onto a session to give it to that one")}
      className={`group/ready relative rounded-md border border-dashed border-slate-500/60 px-2.5 py-2 hover:bg-raised/40 ${dragging ? "opacity-50" : ""}`}
    >
      <div className="flex min-w-0 items-center gap-2">
        {by ? (
          <SessionBadge mark={by} />
        ) : (
          <span title={t("Written by you")} className="grid size-5 shrink-0 place-items-center rounded border border-line text-slate-500">
            <User className="size-3" />
          </span>
        )}
        <button type="button" onClick={onOpen} title={t("Open it in the editor")} className="action-text min-w-0 truncate text-left font-medium text-slate-100">
          {p.name}
        </button>
        {isNew && <span className="shrink-0 rounded-full bg-ai/20 px-1.5 text-[10px] font-medium text-ai">{t("new")}</span>}
        <span className="ml-auto shrink-0 text-[11px] text-slate-500">{age}</span>
      </div>
      {p.preview && <p className="mt-1 line-clamp-3 text-[12px] whitespace-pre-line text-slate-400">{plain(p.preview)}</p>}
      {waitsForClear && (
        <p role="status" className="mt-1.5 flex items-center gap-1.5 rounded bg-ai/10 px-2 py-1 text-[12px] text-ai">
          <Eraser className="size-3.5 shrink-0" />
          <span className="min-w-0 flex-1">{t("Waits for /clear in its terminal: the next conversation there starts with it.")}</span>
          <button type="button" onClick={() => armClear(false)} className="action-text !m-0 shrink-0 !px-1 text-slate-400">
            {t("Take back")}
          </button>
        </p>
      )}
      <div ref={field.ref} className="relative mt-1.5 flex h-7 items-center gap-1.5">
        {starter.can && (
          <span className="flex h-7 min-w-0 items-center rounded-md border border-line">
            <button
              type="button"
              disabled={busy}
              onClick={() => void start(offered)}
              title={offered ? t("Start a new session with this prompt, with {account}", { account: offered.name }) : t("Start a new session with this prompt")}
              className="flex h-full min-w-0 items-center gap-1.5 rounded-l-md px-2 text-[12px] font-medium text-slate-200 hover:bg-raised disabled:opacity-60"
            >
              {busy ? <Loader className="size-3.5 shrink-0 animate-spin" /> : <Play className="size-3.5 shrink-0" />}
              <span className="shrink-0">{t("Start it")}</span>
              {/* Where: the place a session started in last */}
              {starter.lastDeck ? <DeckSign className="size-3.5 shrink-0 text-ai" /> : <RemoteSign className="size-3.5 shrink-0 text-slate-400" />}
              {offered && (
                <span className={`flex min-w-0 items-center gap-1 font-normal ${switched ? "text-changed" : "text-slate-400"}`}>
                  <AccountMark account={offered} size={12} />
                  <span className="truncate">{offered.name}</span>
                </span>
              )}
            </button>
            <button
              type="button"
              aria-haspopup="dialog"
              aria-expanded={field.open}
              title={t("Choose where, the account and only reading; the text can still change")}
              onClick={openField}
              className="flex h-full items-center rounded-r-md border-l border-line px-1.5 text-slate-500 hover:bg-raised hover:text-slate-100"
            >
              <ChevronDown className="size-3" />
            </button>
          </span>
        )}
        {afterClear && !waitsForClear && (
          <button
            type="button"
            onClick={() => armClear(true)}
            title={t("Type /clear in its terminal afterwards: the conversation after it starts with this prompt, handed over by CodeDeck at its start")}
            className="flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-line px-2 text-[12px] text-slate-200 hover:bg-raised"
          >
            <Eraser className="size-3.5" />
            {t("After /clear")}
          </button>
        )}
        <span className="flex-1" />
        <HoverTools show="group-hover/ready:flex">
          <Tool icon={Eye} label={t("View")} says={t("Opens the prompt in its viewer")} onClick={() => (onSeen(), void openFile(p.path, "view").catch(onFail))} />
          <Tool icon={ClipboardCopy} label={t("Copy")} says={t("Copy the text to paste it into a session")} onClick={() => void promptRead(p.name).then(copy).then(onSeen)} />
          <Tool icon={Pencil} label={t("Edit")} onClick={onOpen} />
          <ToolGap />
          <Tool icon={Trash2} label={t("Move to the trash")} danger onClick={() => void promptTrash(p.name).then(onDone, onFail)} />
        </HoverTools>
        {/* At the foot of the column the field opens upwards, floating over the window: the box would cut it off */}
        {field.open && <StartField starter={starter} deck={starter.lastDeck} switchable initialText={text} below={false} anchor={field.ref.current} onStart={(a, body, r, d, m) => void start(a, body, r, d, m)} onClose={() => field.setOpen(false)} />}
      </div>
    </li>
  );
}

/** A prompt that went to a session, under "Earlier": as what, and the way back to "Ready to start". */
export function StartedPrompt({ prompt: p, as, age, onOpen, onDone }: { prompt: PreparedPrompt; as: string; age: string; onOpen: () => void; onDone: () => void }) {
  return (
    <li className="group/started flex h-7 min-w-0 items-center gap-2 rounded-md px-2.5 text-[12px] hover:bg-raised/40">
      <Play className="size-3.5 shrink-0 text-slate-500" />
      <button type="button" onClick={onOpen} title={t("Open it in the editor")} className="action-text min-w-0 truncate text-left text-slate-300">
        {p.name}
      </button>
      <span className="min-w-0 truncate text-[11px] text-slate-500">{as}</span>
      {/* The age stays in sight, the tools left of it (docs/ZEILENWERKZEUGE.md) */}
      <SignsWithTools
        tools={
          <HoverTools show="group-hover/started:flex">
            <Tool icon={Play} label={t("Ready to start again")} says={t("Back to the prompts ready to start")} onClick={() => void promptStarted(p.name, null).then(onDone)} />
            <Tool icon={Pencil} label={t("Edit")} onClick={onOpen} />
            <ToolGap />
            <Tool icon={Trash2} label={t("Move to the trash")} danger onClick={() => void promptTrash(p.name).then(onDone)} />
          </HoverTools>
        }
      >
        <span className="text-[11px] text-slate-500">{age}</span>
      </SignsWithTools>
    </li>
  );
}

type SaveState = "saved" | "pending" | "saving" | "failed";

/**
 * The open prompt: its name (renamed in place), the editor and how saving goes. Saved shortly after
 * typing stops and when it closes; a change made elsewhere (one's own editor) comes in while nothing
 * typed here waits to be saved.
 */
function OpenPrompt({ name, fresh, started, onClose, onRenamed, onTrashed }: { name: string; fresh: boolean; started: boolean; onClose: () => void; onRenamed: (name: string) => void; onTrashed: () => void }) {
  const [text, setText] = useState<string | null>(null);
  const [tokens, setTokens] = useState(0);
  const [state, setState] = useState<SaveState>("saved");
  const [problem, setProblem] = useState<string | null>(null);
  const [draftName, setDraftName] = useState(name);
  const [copied, setCopied] = useState(false);
  const local = useRef("");
  const saved = useRef("");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const gone = useRef(false);
  const nameField = useRef<HTMLInputElement>(null);

  const take = (from: string) => {
    saved.current = local.current = from;
    setText(from);
    setTokens(tokensFor(from.length));
  };

  const save = async () => {
    clearTimeout(timer.current);
    if (gone.current || local.current === saved.current) return;
    const value = local.current;
    setState("saving");
    try {
      await promptWrite(name, value);
      saved.current = value;
      setState(local.current === value ? "saved" : "pending");
      setProblem(null);
    } catch (e) {
      setState("failed");
      setProblem(String(e));
    }
  };
  const saveRef = useRef(save);
  saveRef.current = save;

  useEffect(() => {
    promptRead(name)
      .then(take)
      .catch((e) => setProblem(String(e)));
    // Changed on disk by someone else: taken over unless something typed here waits
    const path = `.scratch/prompts/${name}.md`;
    const stop = onPromptsChanged((change) => {
      if (!change.paths.includes(path)) return;
      if (local.current !== saved.current) return;
      promptRead(name)
        .then((disk) => disk !== saved.current && take(disk))
        .catch(() => {});
    });
    if (fresh) {
      nameField.current?.focus();
      nameField.current?.select();
    }
    return () => {
      stop();
      // Closing saves what is left
      void saveRef.current();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name]);

  const onChange = (value: string) => {
    local.current = value;
    setTokens(tokensFor(value.length));
    setState("pending");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void saveRef.current(), SAVE_AFTER_MS);
  };

  const rename = async () => {
    const to = draftName.trim();
    if (!to || to === name) return setDraftName(name);
    try {
      await save();
      onRenamed(await promptRename(name, to));
    } catch (e) {
      setProblem(String(e));
      setDraftName(name);
    }
  };

  const trash = async () => {
    gone.current = true;
    clearTimeout(timer.current);
    try {
      await promptTrash(name);
      onTrashed();
    } catch (e) {
      gone.current = false;
      setProblem(String(e));
    }
  };

  const status: Record<SaveState, string> = { saved: t("Saved"), pending: t("Not saved yet"), saving: t("Saving…"), failed: t("Not saved") };

  return (
    <div className="flex h-[14rem] shrink-0 flex-col rounded-md border border-line bg-base">
      <div className="flex h-8 shrink-0 items-center gap-1 border-b border-line pr-1 pl-2">
        <input
          ref={nameField}
          value={draftName}
          aria-label={t("Name of the prompt")}
          title={t("Name of the prompt: click to rename")}
          onChange={(e) => setDraftName(e.target.value)}
          onBlur={rename}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") {
              setDraftName(name);
              e.currentTarget.blur();
            }
          }}
          className="min-w-0 flex-1 rounded bg-transparent px-1 text-[12px] font-medium text-slate-100 outline-none hover:bg-raised focus:bg-raised"
        />
        <Tool
          icon={ClipboardCopy}
          label={copied ? t("Copied") : t("Copy")}
          says={t("Copy the text to paste it into a session")}
          active={copied}
          onClick={() => {
            void copy(local.current).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            });
          }}
        />
        {started && <Tool icon={Play} label={t("Ready to start again")} says={t("Back to the prompts ready to start")} onClick={() => void promptStarted(name, null)} />}
        <Tool icon={X} label={t("Close")} says={t("Saved already; it stays in the list")} onClick={onClose} />
        <ToolGap />
        <Tool icon={Trash2} label={t("Move to the trash")} danger onClick={trash} />
      </div>
      {text !== null && <PromptEditor text={text} onChange={onChange} placeholderText={t("Write the prompt here. Enter starts a new line; nothing is sent.")} autoFocus={!fresh} />}
      <div className="flex shrink-0 items-center gap-2 border-t border-line px-2 py-0.5 text-[11px] text-slate-500">
        <span className={state === "failed" ? "text-problem" : ""}>{status[state]}</span>
        <span className="ml-auto">{t("≈ {tokens} tokens", { tokens: formatTokens(tokens) })}</span>
      </div>
      {problem && <p className="px-2 pb-1 text-[12px] text-problem">{problem}</p>}
    </div>
  );
}

/** Tokens, short: `850`, `1.2k`, `12k`. */
function formatTokens(n: number): string {
  return n >= 1000 ? `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}k` : String(n);
}
