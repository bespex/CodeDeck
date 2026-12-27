// The Conversation tab (docs/GESPRAECH.md): one session led from CodeDeck, chosen in the sessions
// column. The turns in the flow (`Turns`), beside them what CodeDeck knows of the turn being read
// (`TurnPanel`), below where one writes (`Composer`).

import { useEffect, useRef, useState } from "react";
import { PanelRight, Search } from "lucide-react";
import { openSession, sessionSeen, type AssistantState, type Session } from "../../../backend";
import { useSessionMarks } from "../../../assistant";
import { t } from "../../../i18n";
import { usePathChoice } from "../../../namedPath";
import { useProjectLook } from "../../../projectLook";
import { say, setDeckSettings, shownIn, useDeckSettings, useShownSession, useTalk } from "../../../talk";
import { busy } from "../../../talkModel";
import { useCovered } from "../../../view";

/** How soon the second Esc has to follow the first to stop the turn. */
const ESC_TWICE = 800;
import { openStartField } from "../../NewSession";
import { SessionBadge } from "../../SessionBadge";
import { TitleField, titleOf } from "../../SessionsPanel";
import { Composer } from "./Composer";
import { TurnPanel, usePanelShown } from "./TurnPanel";
import { SessionMenu, useMove } from "./WholeSession";
import { LimitNote } from "./LimitNote";
import { Interjections } from "./QuickAnswer";
import { PhoneAccess } from "./PhoneAccess";
import { Turns } from "./Turns";
import { FindBar, type Find } from "./FindBar";

export function ConversationView({ assistant }: { assistant: AssistantState }) {
  const shown = useShownSession();
  // None chosen yet (or one of another project): the latest led from the deck, rather than an empty tab
  const session = shownIn(assistant, shown);
  const state = useTalk(session?.id ?? null);
  const root = useProjectLook(undefined)?.path ?? "";
  // Read is a turn whose end was in view (docs/GESPRAECH.md 5.2), in a window one looks at
  const [atEnd, setAtEnd] = useState(true);
  const covered = useCovered();
  const unread = !!session && session.needs === "done" && !session.seen && state.talk.turns.length > 0;
  useEffect(() => {
    if (!unread || !atEnd || !session || covered) return;
    const id = session.id;
    const look = () => document.visibilityState === "visible" && document.hasFocus() && void sessionSeen(id);
    look();
    window.addEventListener("focus", look);
    return () => window.removeEventListener("focus", look);
  }, [unread, atEnd, session?.id, covered]);
  // The turn being read, for the side panel; `null`: the last one (where the reading follows what comes)
  const [reading, setReading] = useState<number | null>(null);
  const [wanted, setWanted] = useState<{ at: number; n: number } | null>(null);
  useEffect(() => setReading(null), [session?.id]);
  const current = Math.min(reading ?? state.talk.turns.length - 1, state.talk.turns.length - 1);
  const [panel, setPanel] = usePanelShown();
  // Renamed in the head; the ⋯ of the session asks for it too
  const [renaming, setRenaming] = useState(false);
  const color = useSessionMarks().of(session?.id ?? "")?.color;
  const off = useDeckSettings().off;
  const converse = assistant.harnesses.some((h) => h.capabilities.converse && !off.includes(h.id));
  // Esc twice stops the running turn, as in the tool's terminal (user, 2026-12-17); once, the field says so.
  // Only where the focus is in the tab: a single Esc stays with what closes (`useEscape`)
  const [escAt, setEscAt] = useState(0);
  const running = busy(state.talk);
  useEffect(() => {
    if (!escAt) return;
    const timer = setTimeout(() => setEscAt(0), ESC_TWICE);
    return () => clearTimeout(timer);
  }, [escAt]);
  // Ctrl+F searches the conversation (`FindBar`); the query stays when one goes to another session
  const [find, setFind] = useState<Find | null>(null);
  const [found, setFound] = useState<{ count: number; turn: number | null }>({ count: 0, turn: null });
  const view = useRef<HTMLDivElement>(null);
  const pathChoice = usePathChoice();
  const openFind = () => setFind((f) => ({ query: f?.query ?? "", index: f?.index ?? 0, focus: Date.now() }));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "f") return;
      // Not when something lies over the tab (the project management has its own Ctrl+F)
      const el = view.current;
      const r = el?.getBoundingClientRect();
      const top = r && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (!el || !top || !el.contains(top)) return;
      e.preventDefault();
      openFind();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => setFind((f) => f && { ...f, index: 0 }), [session?.id]);
  if (!session) return <NotHere session={null} converse={converse} root={root} />;
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key !== "Escape" || e.defaultPrevented || !running || !state.open) return;
    if (escAt && Date.now() - escAt < ESC_TWICE) {
      setEscAt(0);
      void say(session.id, { kind: "stop" }).catch(() => {});
    } else setEscAt(Date.now());
  };
  return (
    <div ref={view} className="flex h-full min-h-0 flex-col" onKeyDown={onKey}>
      {pathChoice}
      <Head session={session} open={state.open} panel={panel} onPanel={() => setPanel(!panel)} onFind={() => (find ? setFind(null) : openFind())} finding={!!find} root={root} renaming={renaming} setRenaming={setRenaming} />
      {!state.known ? null : !state.open && state.talk.turns.length === 0 ? (
        <NotHere session={session} converse={converse && session.capabilities.converse} root={root} />
      ) : (
        <>
          <div className="flex min-h-0 flex-1">
            {/* The search bar over the conversation only, not over the side panel (user, 2026-12-19) */}
            <div className="flex min-h-0 min-w-0 flex-1 flex-col">
              {find && state.talk.turns.length > 0 && <FindBar find={find} count={found.count} turn={found.turn} onChange={setFind} onClose={() => setFind(null)} />}
              <Turns key={session.id} session={session.id} talk={state.talk} root={root} color={color} onEnd={setAtEnd} current={current} onCurrent={setReading} wanted={wanted} pages={assistant.found.pages} find={find ? { needle: find.query.trim().toLowerCase(), index: find.index } : null} onFound={(count, turn) => setFound({ count, turn })} />
            </div>
            {panel && state.talk.turns.length > 0 && <TurnPanel session={session} talk={state.talk} at={current} root={root} pages={assistant.found.pages} onGo={(at) => (setReading(at), setWanted({ at, n: Date.now() }))} />}
          </div>
          {/* Another session asks meanwhile: a line above the field, answered right there (T113) */}
          <Interjections sessions={assistant.sessions} shown={session.id} />
          <LimitNote key={`l-${session.id}`} session={session} talk={state.talk} open={state.open} usage={assistant.usage} />
          <Composer key={`c-${session.id}`} escOnce={!!escAt && running} context={session.context} session={session.id} harness={session.harness} talk={state.talk} interjects={session.capabilities.interject && !!state.interject} account={session.account} usage={assistant.usage.find((u) => u.account === session.account)} open={state.open} joined={panel && state.talk.turns.length > 0} />
        </>
      )}
    </div>
  );
}

/** Fetches a session that runs elsewhere into the deck, or says why not now. */
function MoveHere({ session, root, onError }: { session: Session; root: string; onError: (e: unknown) => void }) {
  const move = useMove(session, root, onError);
  if (!move?.toDeck) return null;
  const { item } = move;
  return (
    <>
      <button
        type="button"
        disabled={item.disabled}
        onClick={item.run}
        className="mt-2.5 ml-2 rounded-md bg-brand-fill px-3 py-1 text-[12px] font-semibold text-on-accent hover:bg-brand-fill-hover disabled:opacity-50"
      >
        {item.label}
      </button>
      {item.disabled && <p className="mt-1.5 text-[12px] text-slate-400">{item.why}</p>}
    </>
  );
}

/** No conversation to show: what this session is instead, and how one gets a session to talk to here.
 *  Also the "?" at the greyed-out tab shows it (`floating`), closing with `onDone` once one acts. */
export function NotHere({ session, converse, root, floating = false, onDone }: { session: Session | null; converse: boolean; root: string; floating?: boolean; onDone?: () => void }) {
  const [failed, setFailed] = useState<string | null>(null);
  const canGo = !!session && session.doors.length > 0 && session.doors[0] !== "deck";
  return (
    <div className={floating ? "" : "flex justify-center px-6 py-10"}>
      <div className={`deck-card flex max-w-md flex-col gap-4 rounded-lg px-6 py-5 text-[13px] text-slate-300 ${floating ? "border border-line shadow-xl" : ""}`}>
        {session ? (
          <div>
            <p className="mb-1 text-[14px] font-semibold text-slate-100">{t("This session runs in its terminal")}</p>
            <p className="text-slate-400">{t("The Conversation tab shows only sessions started in the deck. You go on with this one where it runs.")}</p>
            {canGo && (
              <button
                type="button"
                onClick={() => openSession(root, session.id, "auto").then(() => onDone?.(), (e) => setFailed(String(e)))}
                className="mt-2.5 rounded-md border border-line px-3 py-1 text-[12px] hover:bg-raised"
              >
                {t("Go to it")}
              </button>
            )}
            <MoveHere session={session} root={root} onError={(e) => setFailed(String(e))} />
            {failed && <p className="selectable mt-1.5 text-[12px] text-problem">{failed}</p>}
          </div>
        ) : (
          <div>
            {/* At the greyed-out tab there is no session of the deck to choose */}
            <p className="mb-1 text-[14px] font-semibold text-slate-100">{floating ? t("No session in the deck") : t("No conversation chosen")}</p>
            <p className="text-slate-400">{floating ? t("The Conversation tab shows only sessions started in the deck.") : t("Click a session in the sessions column, or use Alt+↓ and Alt+↑.")}</p>
          </div>
        )}
        {converse ? (
          <div className={session ? "border-t border-line pt-4" : ""}>
            <p className="mb-2 font-semibold text-slate-100">{t("Start a session in the deck")}</p>
            <ol className="flex flex-col gap-1.5 text-slate-400">
              {[
                t("Open the ▾ beside “New session” at the top of the sessions column."),
                t("Choose “In the deck · unofficial”."),
                t("Write your first prompt and start: the conversation shows here."),
              ].map((step, i) => (
                <li key={i} className="flex gap-2.5">
                  <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-raised text-[11px] font-semibold text-slate-200">{i + 1}</span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
            <button
              type="button"
              onClick={() => {
                setDeckSettings({ start: true });
                openStartField();
                onDone?.();
              }}
              className="mt-3 rounded-md bg-brand-fill px-3 py-1 text-[12px] font-semibold text-on-accent hover:bg-brand-fill-hover"
            >
              {t("New session in the deck …")}
            </button>
          </div>
        ) : (
          <p className="border-t border-line pt-4 text-slate-400">{t("The AI tool of this project cannot be led from the deck yet.")}</p>
        )}
      </div>
    </div>
  );
}

/** Whom one talks to: the same sign as on its card, so that it is never a guess. */
function Head({ session, open, panel, onPanel, onFind, finding, root, renaming, setRenaming }: { session: Session; open: boolean; panel: boolean; onPanel: () => void; onFind: () => void; finding: boolean; root: string; renaming: boolean; setRenaming: (on: boolean) => void }) {
  const mark = useSessionMarks().of(session.id);
  return (
    // The stroke in its colour, as on its card in the sessions column
    <div style={mark ? { boxShadow: `inset 3px 0 0 ${mark.color}` } : undefined} className="flex h-9 shrink-0 items-center gap-2 border-b border-line px-4 text-[12px] text-slate-400">
      {mark && <SessionBadge mark={mark} />}
      {/* Renamed right here: the conversation is where one knows best what it is about */}
      {renaming ? (
        <TitleField session={session} onDone={() => setRenaming(false)} />
      ) : (
        <button type="button" onClick={() => setRenaming(true)} title={t("Rename")} className="action-text min-w-0 truncate text-left font-semibold text-slate-100">
          {titleOf(session)}
        </button>
      )}
      {/* Right behind the title, where one looks (user, 2026-12-19: at the far right it was hidden) */}
      <button type="button" onClick={onFind} aria-pressed={finding} title={t("Search in the conversation · Ctrl+F")} className={`ml-1 shrink-0 rounded p-1 hover:bg-raised hover:text-slate-100 ${finding ? "bg-raised text-ai" : ""}`}>
        <Search className="size-3.5" />
      </button>
      {/* Model and mode stand below, beside the field, where they are chosen (user, 2026-12-19: not twice) */}
      <span className="ml-auto shrink-0">{open ? t("in the deck · unofficial") : t("ended")}</span>
      {/* Led from the deck, it can be led from a phone in the local network as well (docs/WEBZUGRIFF.md) */}
      {open && <PhoneAccess session={session.id} />}
      {/* While the side panel is hidden its foot is too: what one can do with the session, behind ⋯ here */}
      {!panel && <SessionMenu session={session} root={root} />}
      <button
        type="button"
        onClick={onPanel}
        aria-pressed={panel}
        title={panel ? t("Hide the side panel") : t("Show what CodeDeck knows of each turn beside the conversation")}
        className={`shrink-0 rounded p-1 hover:bg-raised hover:text-slate-100 ${panel ? "text-slate-200" : ""}`}
      >
        <PanelRight className="size-3.5" />
      </button>
    </div>
  );
}
