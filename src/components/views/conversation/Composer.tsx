// Where one writes to a session led from the deck, and how it works (its mode and model) right below.

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { CornerDownLeft, ImagePlus, MessageSquareQuote, Square, Undo2, X } from "lucide-react";
import { dropAnswerNote, notesText, sentAnswerNotes, useAnswerNotes, type AnswerNote } from "../../../answerNotes";
import { clipboardPaste, type AccountUsage as AccountUsageFigures, type SessionContext } from "../../../backend";
import { fitHeight } from "../../../fieldHeight";
import { t } from "../../../i18n";
import { draftOf, keepDraft, onDraftChanged, rememberChoices, say, setDeckSettings, useComposerFocusRequest, useDeckSettings } from "../../../talk";
import { busy, splitModels, waitingOn, type Choice, type Command, type Talk } from "../../../talkModel";
import { DropUp } from "../../DropUp";
import { AccountMark } from "../../ProjectMark";
import { accountLook, useAccounts } from "../../../accounts";
import { useEscape } from "../../DialogFrame";
import { AccountUsage } from "../../UsagePanel";
import { useGlance } from "./glance";

/** A mode in CodeDeck's words (the adapter says which kind it is); one CodeDeck does not know under the tool's own name. */
export function modeWords(mode: Choice): { label: string; about?: string } {
  switch (mode.kind) {
    case "plan":
      return { label: t("Plan"), about: t("Reads and plans, changes nothing until you approve the plan") };
    case "ask":
      return { label: t("Ask"), about: t("Asks before every change and every command") };
    case "edits_free":
      return { label: t("Edit files"), about: t("Changes files without asking, asks before commands") };
    case "auto":
      return { label: t("Auto"), about: t("Decides itself what is safe and asks only before risky steps") };
    default:
      return { label: mode.label };
  }
}

/** A model as the field names it: the tool's default by the model it stands for (user, 2026-12-18:
 *  "Default" alone tells nobody what runs). */
export function modelWords(model: Choice): { label: string; about?: string } {
  if (!model.standard) return { label: model.label };
  return {
    label: model.label ? t("Default · {model}", { model: model.label }) : t("Default"),
    about: t("The model the tool recommends; it may change with the tool's updates"),
  };
}

/** The account the session runs in, apart from what can be chosen beside it (user, 2026-12-18): it is no
 *  choice, it cannot change during a session. */
function AccountChip({ dir, usage, model }: { dir: string; usage?: AccountUsageFigures; model: string | null }) {
  const look = accountLook(useAccounts(), dir);
  // With what it has used: the account this conversation spends is the one that counts here (user, 2026-12-19)
  return (
    <span className="flex h-6 max-w-56 shrink-0 items-center gap-1.5 rounded-md border border-line pl-1.5 text-[12px] text-slate-300">
      <span title={t("Runs in the account {account} ({dir})", { account: look.name, dir })} className="flex min-w-0 items-center gap-1.5 pr-1.5">
        <AccountMark account={look} size={12} />
        <span className="truncate">{look.name}</span>
      </span>
      <AccountUsage usage={usage} model={model} />
    </span>
  );
}

/** A picture to go with the prompt, as the tool takes it. */
interface Picture {
  media: string;
  data: string;
  name: string;
}

/** The kinds of picture the tools take (T118). */
const PICTURES = ["image/png", "image/jpeg", "image/gif", "image/webp"];
/** Larger ones are refused before they go: the tool would refuse them anyway. */
const PICTURE_MAX = 5_000_000;

function pictureOf(file: File): Promise<Picture> {
  return new Promise((resolve, reject) => {
    if (!PICTURES.includes(file.type)) return reject(t("{name}: only PNG, JPEG, GIF and WebP pictures go along", { name: file.name || t("picture") }));
    if (file.size > PICTURE_MAX) return reject(t("{name}: larger than 5 MB", { name: file.name || t("picture") }));
    const reader = new FileReader();
    reader.onload = () => resolve({ media: file.type, data: String(reader.result).split(",")[1] ?? "", name: file.name || t("picture") });
    reader.onerror = () => reject(String(reader.error));
    reader.readAsDataURL(file);
  });
}

/** Pasted text that names files: every line an absolute path or a `file://` address. */
function looksLikeFiles(text: string): boolean {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  return lines.length > 0 && lines.length <= 50 && lines.every((l) => l.startsWith("file://") || (l.startsWith("/") && !/\s{2}/.test(l)));
}

/** The commands that fit what is typed: only while the field holds `/` and a word, nothing else. */
function commandsFor(text: string, commands: Command[]): Command[] {
  const typed = /^\/([\w:.-]*)$/.exec(text);
  if (!typed) return [];
  const word = typed[1].toLowerCase();
  return commands.filter((c) => c.name.toLowerCase().startsWith(word)).slice(0, 8);
}

/** How full the session's context is, for a line beside the field. */
const SEND_WORDS = ["Send", "Queue", "Interject"] as const;

/** What a click on the send button does now: between turns it sends, whatever is held. */
function sendWord(running: boolean, interjects: boolean, held: "ctrl" | "alt" | null): (typeof SEND_WORDS)[number] {
  if (!running) return "Send";
  return held === "alt" && interjects ? "Interject" : "Queue";
}

function contextWords(context: SessionContext): { short: string; title: string } {
  const k = (n: number) => `${Math.round(n / 1000)}k`;
  if (!context.window) return { short: t("Context {used}", { used: k(context.used) }), title: t("{used} tokens in the context", { used: context.used.toLocaleString() }) };
  const share = Math.round((context.used / context.window) * 100);
  return { short: t("Context {share} %", { share }), title: t("{used} of {window} tokens in the context", { used: k(context.used), window: k(context.window) }) };
}

/** Which modifier is held, for the send button to say what a click does (T140). Forgotten when the
 *  window loses the keyboard, else a key released elsewhere would stay "held". */
function useHeldKey(): "ctrl" | "alt" | null {
  const [held, setHeld] = useState<"ctrl" | "alt" | null>(null);
  useEffect(() => {
    // On the release of a modifier its own flag may still be set (WebKitGTK): the released key counts as up
    const look = (e: KeyboardEvent | PointerEvent) => {
      const up = e.type === "keyup" ? (e as KeyboardEvent).key : null;
      const alt = e.altKey && up !== "Alt";
      const ctrl = (e.ctrlKey && up !== "Control") || (e.metaKey && up !== "Meta");
      setHeld(alt ? "alt" : ctrl ? "ctrl" : null);
    };
    const off = () => setHeld(null);
    window.addEventListener("keydown", look);
    window.addEventListener("keyup", look);
    // A key released while another window had the keyboard: the pointer tells the truth again
    window.addEventListener("pointermove", look);
    window.addEventListener("blur", off);
    return () => {
      window.removeEventListener("keydown", look);
      window.removeEventListener("keyup", look);
      window.removeEventListener("pointermove", look);
      window.removeEventListener("blur", off);
    };
  }, []);
  return held;
}

/** Where one writes to the session. Between turns Ctrl+Enter and Alt+Enter send; during a turn
 *  Ctrl+Enter (and a click) queue it for after the turn, Alt+Enter puts it into the turn, where the
 *  tool can (`interjects`). */
export function Composer({ session, harness, talk, open, joined, escOnce = false, context = null, interjects = false, account = null, usage }: { session: string; harness: string; talk: Talk; open: boolean; joined: boolean; escOnce?: boolean; context?: SessionContext | null; interjects?: boolean; account?: string | null; usage?: AccountUsageFigures }) {
  const held = useHeldKey();
  const glance = useGlance();
  const [text, setText] = useState(() => draftOf(session));
  // Kept where one writes, not whenever the text changes: a second field of this session (in another window)
  // follows the draft, and would write back what the first one has gone beyond already
  const write = (next: string) => {
    setText(next);
    keepDraft(session, next);
  };
  const [pictures, setPictures] = useState<Picture[]>([]);
  const [chosen, setChosen] = useState(0);
  // Esc closes the list until the text changes
  const [listOff, setListOff] = useState<string | null>(null);
  const offered = listOff === text ? [] : commandsFor(text, talk.commands);
  useEffect(() => setChosen(0), [offered.length]);
  const addPictures = (files: File[]) => {
    for (const file of files)
      pictureOf(file).then(
        (p) => setPictures((all) => [...all, p]),
        (why) => setFailed(String(why)),
      );
  };
  const take = (c: Command) => {
    write(`/${c.name} `);
    field.current?.focus();
  };
  const [failed, setFailed] = useState<string | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const focusWanted = useComposerFocusRequest();
  useEffect(() => {
    // In the overview only when chosen to be answered: going through its list with the arrow keys would end in
    // the first field
    if ((glance ? glance.write : focusWanted > 0) && open) {
      const id = requestAnimationFrame(() => {
        const el = field.current;
        el?.focus();
        // Behind a draft left there, to go on with it
        el?.setSelectionRange(el.value.length, el.value.length);
      });
      return () => cancelAnimationFrame(id);
    }
  }, [focusWanted, open, session, glance?.write]);
  const running = busy(talk);
  const waits = waitingOn(talk);
  // The draft changed elsewhere: what waited and was not asked came back (`giveBack`), or one wrote in the
  // other field of this session, the overview's or the project's
  useEffect(() => onDraftChanged(session, () => setText(draftOf(session))), [session]);
  // As tall as its text, up to a third of the window
  useLayoutEffect(() => {
    if (field.current) fitHeight(field.current);
  }, [text]);
  // Comments made in Marq on its answers: they go before the prompt, the quoted block with the remark
  const notes = useAnswerNotes(session);
  // A long press or a right click on the button offers both (T140): on Linux the window manager
  // often takes Alt with the mouse button for itself
  const [choosing, setChoosing] = useState(false);
  const pressed = useRef<{ timer: number; long: boolean } | null>(null);
  const canChoose = running && interjects;
  const chooser = useRef<HTMLSpanElement>(null);
  useEscape(() => setChoosing(false), choosing);
  useEffect(() => {
    if (!choosing) return;
    const away = (e: PointerEvent) => !chooser.current?.contains(e.target as Node) && setChoosing(false);
    window.addEventListener("pointerdown", away);
    return () => window.removeEventListener("pointerdown", away);
  }, [choosing]);
  // The turn ended while choosing: there is nothing to choose any more
  useEffect(() => {
    if (!canChoose) setChoosing(false);
  }, [canChoose]);
  const send = (into = false) => {
    setChoosing(false);
    const typed = text.trim();
    if ((!typed && pictures.length === 0 && notes.length === 0) || !open) return;
    const prompt = notes.length ? [notesText(notes), typed].filter(Boolean).join("\n\n") : typed;
    const going = pictures;
    write("");
    setPictures([]);
    setFailed(null);
    if (notes.length) sentAnswerNotes(session);
    say(session, { kind: into && running && interjects ? "interject" : "prompt", text: prompt, images: going.map(({ media, data }) => ({ media, data })) }).catch((e) => {
      // Not lost: it is back in the field
      write(prompt);
      setPictures(going);
      setFailed(String(e));
    });
  };
  const about = context ? contextWords(context) : null;
  return (
    // Set off like the bars at the foot of the other columns: its own surface, its row of controls as high as theirs
    <div className="zone-bar relative shrink-0 bg-panel">
      {/* The line above only where the conversation is: under the side panel its foot and this are one surface */}
      <div aria-hidden className="absolute top-0 left-0 h-px bg-line" style={{ right: joined ? "16rem" : 0 }} />
      <div className="px-4 pt-2.5 pb-3">
        {notes.length > 0 && <NotesWaiting notes={notes} />}
        {talk.queued.map((q) => (
          // Taking it back is a button of its own (user, 2026-12-17: as bare text it did not look clickable)
          <p key={q.id} className="mb-1.5 flex items-center gap-2 text-[12px] text-slate-400">
            <span className="shrink-0">{q.now ? t("Goes into this turn at its next step:") : t("Waits for this turn to end:")}</span>
            <span className="min-w-0 truncate text-slate-200">{q.text}</span>
            <button
              type="button"
              onClick={() => say(session, { kind: "unqueue", id: q.id }).catch((e) => setFailed(String(e)))}
              title={t("Back into the field, to change it or send it later")}
              className="flex h-6 shrink-0 items-center gap-1 rounded-md border border-line px-1.5 text-slate-200 hover:border-ai/60 hover:bg-raised hover:text-slate-50"
            >
              <Undo2 className="size-3.5 text-ai" />
              {t("Get it back")}
            </button>
            {/* An × throws away, here as everywhere; what is being written stays as it is (user, 2026-12-19) */}
            <button
              type="button"
              onClick={() => say(session, { kind: "unqueue", id: q.id, discard: true }).catch((e) => setFailed(String(e)))}
              title={t("Discard it: it is not sent, the field stays as it is")}
              aria-label={t("Discard it: it is not sent, the field stays as it is")}
              className="-ml-1 grid size-6 shrink-0 place-items-center rounded-md text-slate-400 hover:bg-raised hover:text-slate-100"
            >
              <X className="size-3.5" />
            </button>
          </p>
        ))}
        {failed && <p className="selectable mb-1.5 text-[12px] text-problem">{failed}</p>}
        {/* One frame: what one writes, and below it in the same frame how and when it goes */}
        <div
          className="relative rounded-lg border border-line bg-base focus-within:border-ai/70"
          onDragOver={(e) => e.dataTransfer.types.includes("Files") && e.preventDefault()}
          onDrop={(e) => {
            const files = [...e.dataTransfer.files];
            if (files.length === 0) return;
            e.preventDefault();
            addPictures(files);
          }}
        >
          {/* "/" at the start: its commands and skills to choose from (T118) */}
          {offered.length > 0 && (
            <ul role="listbox" aria-label={t("Commands")} className="surface-overlay absolute bottom-full left-0 z-30 mb-1 max-h-72 w-[26rem] max-w-full overflow-y-auto rounded-lg py-1 text-[12px]">
              {offered.map((c, i) => (
                <li key={c.name} role="option" aria-selected={i === chosen}>
                  <button
                    type="button"
                    onMouseDown={(e) => (e.preventDefault(), take(c))}
                    className={`flex w-full items-baseline gap-2 px-3 py-1 text-left ${i === chosen ? "bg-raised text-slate-50" : "text-slate-300 hover:bg-raised/60"}`}
                  >
                    <span className="shrink-0 font-mono text-slate-100">/{c.name}</span>
                    {c.hint && <span className="shrink-0 font-mono text-slate-500">{c.hint}</span>}
                    {c.about && <span className="min-w-0 truncate text-slate-500">{c.about}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {pictures.length > 0 && (
            <div className="flex flex-wrap gap-2 px-3 pt-2">
              {pictures.map((p, i) => (
                <span key={i} className="group relative" title={p.name}>
                  <img src={`data:${p.media};base64,${p.data}`} alt={p.name} className="h-14 max-w-24 rounded border border-line object-cover" />
                  <button
                    type="button"
                    onClick={() => setPictures((all) => all.filter((_, j) => j !== i))}
                    aria-label={t("Remove")}
                    className="absolute -top-1.5 -right-1.5 grid size-4 place-items-center rounded-full border border-line bg-panel text-slate-300 hover:text-problem"
                  >
                    <X className="size-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
          <textarea
            ref={field}
            value={text}
            rows={2}
            disabled={!open}
            onChange={(e) => write(e.target.value)}
            onPaste={(e) => {
              const files = [...e.clipboardData.files].filter((f) => f.type.startsWith("image/"));
              if (files.length > 0) {
                e.preventDefault();
                return addPictures(files);
              }
              // The webview hands over no screenshot that lives only in the clipboard, and files copied
              // in a file manager as text at best: then the system's clipboard is asked (`clipboard.rs`)
              const pasted = e.clipboardData.getData("text/plain");
              if (pasted && !looksLikeFiles(pasted)) return;
              e.preventDefault();
              const el = e.currentTarget;
              const [from, to] = [el.selectionStart, el.selectionEnd];
              const put = (s: string) => {
                write(el.value.slice(0, from) + s + el.value.slice(to));
                requestAnimationFrame(() => el.setSelectionRange(from + s.length, from + s.length));
              };
              clipboardPaste(pasted || null).then(
                (found) => {
                  if (found.length === 0) return pasted ? put(pasted) : setFailed(t("Nothing in the clipboard that the session can take."));
                  const taken = found.filter((f) => f.data && f.media);
                  setPictures((all) => [...all, ...taken.map((f) => ({ media: f.media!, data: f.data!, name: f.name }))]);
                  // Documents and other files go by their path: the session reads them itself
                  const named = found.filter((f) => !(f.data && f.media) && f.path).map((f) => f.path!);
                  if (named.length) put(named.join(named.length > 1 ? "\n" : " "));
                },
                (why) => (pasted ? put(pasted) : setFailed(String(why))),
              );
            }}
            onKeyDown={(e) => {
              if (offered.length > 0) {
                const move = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
                if (move) {
                  e.preventDefault();
                  return setChosen((chosen + move + offered.length) % offered.length);
                }
                if ((e.key === "Enter" && !e.ctrlKey && !e.metaKey) || e.key === "Tab") {
                  e.preventDefault();
                  return take(offered[chosen]);
                }
                if (e.key === "Escape") {
                  // The list goes; this Esc counts toward nothing else
                  e.preventDefault();
                  return setListOff(text);
                }
              }
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey || e.altKey)) {
                e.preventDefault();
                send(e.altKey);
              }
            }}
            placeholder={open ? t("Write to the session …") : t("The session has ended. Continue it to write to it.")}
            className="block w-full resize-none bg-transparent px-3 pt-2 pb-1 text-[13px] leading-relaxed outline-none disabled:opacity-60"
          />
          <div className="flex h-8 items-center gap-3 px-1.5 text-[12px] whitespace-nowrap text-slate-500">
            {account && (
              <AccountChip
                dir={account}
                usage={usage}
                model={(() => {
                  const m = talk.model ? talk.models.find((c) => c.id === talk.model) : null;
                  return m ? `${m.id} ${m.label}` : talk.model;
                })()}
              />
            )}
            {open && !glance && <WorkChoices session={session} harness={harness} account={account} talk={talk} onFailed={setFailed} />}
            {about && (
              <span title={about.title} className="shrink-0">
                {about.short}
              </span>
            )}
            <span className="truncate">{escOnce ? <span className="text-slate-200">{t("Esc again stops the turn")}</span> : waits ? t("The session waits for your answer above.") : running ? t("The session is working.") : ""}</span>
            <span className="ml-auto flex shrink-0 items-center gap-2">
              {/* What goes along with the prompt sits by the send button, set well apart from it (user, 2026-12-19) */}
              {open && (
                <label title={t("Add a picture; pasting one (also a screenshot) or dropping it into the field works too. Pasted files of other kinds go by their path.")} className="mr-4 grid size-6 shrink-0 cursor-pointer place-items-center rounded-md text-slate-400 hover:bg-raised hover:text-slate-100">
                  <ImagePlus className="size-3.5" />
                  <input type="file" accept={PICTURES.join(",")} multiple className="hidden" onChange={(e) => (addPictures([...(e.target.files ?? [])]), (e.target.value = ""))} />
                </label>
              )}
              {running && (
                <button
                  type="button"
                  onClick={() => say(session, { kind: "stop" }).catch((e) => setFailed(String(e)))}
                  title={talk.queued.length ? t("What waits comes back into the field") : undefined}
                  className="flex h-6 items-center gap-1.5 rounded-md border border-problem px-2 text-problem hover:bg-raised"
                >
                  <Square className="size-3" />
                  {t("Stop this turn")}
                </button>
              )}
              <span ref={chooser} className="relative flex">
                {choosing && canChoose && (
                  <span role="menu" className="surface-overlay absolute right-0 bottom-full z-30 mb-1.5 flex w-64 flex-col rounded-lg p-1 text-[12px] whitespace-normal">
                    <button type="button" role="menuitem" onClick={() => send(false)} className="flex flex-col items-start rounded-md px-2.5 py-1.5 text-left hover:bg-raised">
                      <span className="font-semibold text-slate-100">{t("Queue")}</span>
                      <span className="text-slate-400">{t("After this turn")} · {t("Ctrl+Enter")}</span>
                    </button>
                    <button type="button" role="menuitem" onClick={() => send(true)} className="flex flex-col items-start rounded-md px-2.5 py-1.5 text-left hover:bg-raised">
                      <span className="font-semibold text-slate-100">{t("Interject")}</span>
                      <span className="text-slate-400">{t("Into this turn, read at its next step")} · Alt+Enter</span>
                    </button>
                  </span>
                )}
              <button
                type="button"
                disabled={!open || (!text.trim() && pictures.length === 0 && notes.length === 0)}
                onPointerDown={(e) => {
                  if (!canChoose || e.button !== 0) return;
                  const press = { long: false, timer: 0 };
                  press.timer = window.setTimeout(() => ((press.long = true), setChoosing(true)), 450);
                  pressed.current = press;
                }}
                onPointerUp={() => pressed.current && clearTimeout(pressed.current.timer)}
                onPointerLeave={() => pressed.current && clearTimeout(pressed.current.timer)}
                onContextMenu={(e) => {
                  if (!canChoose) return;
                  e.preventDefault();
                  setChoosing(true);
                }}
                onClick={(e) => {
                  // The release of a long press is no click
                  const long = pressed.current?.long;
                  pressed.current = null;
                  if (!long) send(e.altKey);
                }}
                title={running ? (interjects ? t("Click or Ctrl+Enter: after this turn · Alt+Enter, a long press or a right click: into this turn") : t("Ctrl+Enter: after this turn")) : t("Ctrl+Enter or Alt+Enter")}
                // In the overview the one filled button is the way into the project (user, 2026-12-27)
                className={`flex h-6 items-center gap-1.5 rounded-md px-2.5 font-semibold disabled:opacity-50 ${glance ? "border border-brand text-slate-100 hover:bg-raised" : "bg-brand-fill text-on-accent hover:bg-brand-fill-hover"}`}
              >
                <CornerDownLeft className="size-3.5" />
                {/* All its words in one cell, only one seen: held keys change the word, never the width */}
                <span className="grid">
                  {SEND_WORDS.map((w) => (
                    <span key={w} className={`col-start-1 row-start-1 ${w === sendWord(running, interjects, held) ? "" : "invisible"}`}>
                      {t(w)}
                    </span>
                  ))}
                </span>
              </button>
              </span>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * How the session works, beside where one writes to it: its mode (asking before changes, planning
 * first, deciding itself) and its model. The mode chosen is also where the next session of this
 * tool in the deck starts, so that its first prompt does not ask what is always allowed.
 */
function WorkChoices({ session, harness, account, talk, onFailed }: { session: string; harness: string; account: string | null; talk: Talk; onFailed: (why: string) => void }) {
  const settings = useDeckSettings();
  const modes = settings.modes;
  const fail = (e: unknown) => onFailed(String(e));
  // What the tool offers, kept for the start field of the next session in the deck
  // (with the settings among the reasons: what came before they were read is taken in then)
  useEffect(() => rememberChoices(harness, account, talk.offeredAt, talk.modes, talk.models), [harness, account, talk.offeredAt, talk.modes, talk.models, settings]);
  // Pinned favourites (or tool's primary models) first, the rest reachable under "More"
  const modelSplit = splitModels(talk.models, settings.favorites?.[harness], talk.model);
  const mode = talk.modes.find((m) => m.id === talk.mode);
  const shownModel = talk.models.find((m) => m.id === talk.model);
  return (
    <span className="flex shrink-0 items-center gap-1">
      {talk.modes.length > 0 && (
        <DropUp
          label={t("Mode")}
          title={t("Mode: what the session may do without asking. A new session in the deck starts in the mode chosen last.")}
          value={talk.mode}
          shown={mode ? modeWords(mode).label : t("Mode")}
          options={talk.modes.map((m) => ({ id: m.id, ...modeWords(m) }))}
          onChoose={(mode) => {
            setDeckSettings({ modes: { ...modes, [harness]: mode } });
            say(session, { kind: "mode", mode }).catch(fail);
          }}
        />
      )}
      {modelSplit.primary.length > 0 && (
        <DropUp
          label={t("Model")}
          title={t("Model")}
          value={talk.model}
          shown={shownModel ? modelWords(shownModel).label : (talk.model ?? t("Model"))}
          options={modelSplit.primary.map((m) => ({ id: m.id, ...modelWords(m) }))}
          moreOptions={modelSplit.more.map((m) => ({ id: m.id, ...modelWords(m) }))}
          onChoose={(model) => say(session, { kind: "model", model }).catch(fail)}
        />
      )}
    </span>
  );
}

/** The comments from Marq that go with the next prompt: each with its block and remark, to be taken out. */
function NotesWaiting({ notes }: { notes: AnswerNote[] }) {
  return (
    <div className="mb-2 flex flex-col gap-1 rounded-md border border-ai/40 bg-ai/[0.06] px-2.5 py-1.5">
      <p className="flex items-center gap-1.5 text-[11px] text-ai">
        <MessageSquareQuote className="size-3.5" />
        {t("Your comments from Marq go with the next prompt")}
      </p>
      {notes.map((n) => (
        <div key={n.id} className="group/note flex items-start gap-2 text-[12px]">
          <span className="w-12 shrink-0 text-[11px] text-slate-500">{t("Turn {n}", { n: n.turn + 1 })}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate border-l-2 border-line pl-2 text-slate-500">{n.quote.split("\n")[0]}</span>
            <span className="block text-slate-200">{n.text}</span>
          </span>
          <button type="button" onClick={() => dropAnswerNote(n.id)} title={t("Not with the prompt")} aria-label={t("Not with the prompt")} className="grid size-5 shrink-0 place-items-center rounded text-slate-500 hover:bg-raised hover:text-slate-100">
            <X className="size-3" />
          </button>
        </div>
      ))}
    </div>
  );
}
