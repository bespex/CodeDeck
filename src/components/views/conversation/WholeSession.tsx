// The session as a whole, at the foot of the side panel (user, 2026-12-17): what it changed since the
// commit, handing it on and finishing it as buttons of their own, everything else one can do with it behind ⋯.

import { useState } from "react";
import { ArrowUpRight, CheckCheck, Copy, Forward, MessagesSquare, MoreHorizontal, Pencil, Quote, RadioTower, RotateCcw, ScanSearch, Square, Trash2, X } from "lucide-react";
import { moveSession, stopSession, type Session } from "../../../backend";
import { awaitSessionStart, cancelAwaitedStart, useDeckSettings } from "../../../talk";
import { useSessionMarks } from "../../../assistant";
import { askHandOn, canHandOn } from "../../../handOn";
import { plural, t } from "../../../i18n";
import { sessionReference } from "../../../reference";
import { askReview } from "../../../review";
import { useReviewed } from "../../../reviewed";
import { useUncommitted } from "../../../uncommitted";
import { openView } from "../../../view";
import { useContextMenu, type MenuItem } from "../../ContextMenu";
import { CleanUpDialog } from "./CleanUpDialog";
import { FinishDialog } from "./FinishDialog";
import { FinishingLine } from "./Finishing";

/** What the card of a session adds to its menu: its own way of handing on, its tmux commands, taking it off the list. */
export interface CardParts {
  /** Hands on and says so on the card */
  handOn: () => void;
  startCommand?: string;
  restart?: () => void;
  remove?: { run: () => void; can: boolean };
}

/**
 * Moving a session to the other place, led from the deck or remote (user, 2026-12-18): the same conversation; a
 * running one is ended and continued there. One item for the menu, the place on the card and the buttons of the
 * Conversation tab (user, 2026-12-25). While it cannot move it stays, greyed out with the reason; `null` where it
 * never can (the backend decides, `doors.rs`).
 */
export function useMove(session: Session, root: string, onError: (e: unknown) => void): { toDeck: boolean; item: MenuItem } | null {
  const deckOff = useDeckSettings().off.includes(session.harness);
  const [moving, setMoving] = useState(false);
  const can = session.actions.includes("toDeck") || session.actions.includes("toTerminal");
  if (!root || (!can && !session.noMove)) return null;
  const toDeck = can ? session.actions.includes("toDeck") : !session.doors.includes("deck");
  if (toDeck && deckOff) return null;
  const ended = session.status === "ended";
  const run = () => {
    if (moving) return;
    setMoving(true);
    if (toDeck) awaitSessionStart("deck", [], session.id);
    moveSession(root, session.id, toDeck)
      .catch((e) => {
        if (toDeck) cancelAwaitedStart();
        onError(e);
      })
      .finally(() => setMoving(false));
  };
  const what = toDeck
    ? ended ? t("its conversation in the Conversation tab") : t("same conversation, in the deck")
    : ended ? t("in tmux: terminal, desktop app, browser") : t("same conversation, in tmux");
  const why = moving
    ? t("Being moved…")
    : session.noMove === "outside"
      ? t("CodeDeck did not start it: end it where it runs, then it can go on in the deck")
      : t("Only once its turn is over");
  const disabled = !can || moving;
  return {
    toDeck,
    item: {
      icon: toDeck ? MessagesSquare : RadioTower,
      label: toDeck ? (ended ? t("Continue in the deck") : t("Move to the deck")) : t("Continue remote"),
      // The reason in sight, not only in the tooltip
      hint: disabled ? why : what,
      disabled,
      why,
      run,
    },
  };
}

/**
 * Everything one can do with the session as a whole, one menu for its card and its ⋯ (user, 2026-12-17: it was
 * two lists in no order). Three groups: its work (hand on, a second opinion, its changes), what can be copied
 * for the AI, and the session itself (rename, restart, finish, end, clean up, off the list).
 */
export function useSessionActions(session: Session, root: string, onRename?: () => void, card?: CardParts) {
  const mark = useSessionMarks().of(session.id);
  const [cleaning, setCleaning] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const fail = (e: unknown) => setFailed(String(e));
  // Acts at once, no dialog: where the request went is said for a moment
  const [handed, setHanded] = useState<"asked" | "copied" | null>(null);
  const handOn =
    card?.handOn ??
    (() => {
      setFailed(null);
      askHandOn(session)
        .then((how) => {
          setHanded(how);
          setTimeout(() => setHanded(null), 10_000);
        })
        .catch(fail);
    });
  const ended = session.status === "ended";
  const canStop = session.actions.includes("stop") && !ended;
  const move = useMove(session, root, fail);
  const work: MenuItem[] = [
    { icon: Forward, ai: true, label: t("Hand on to a new session"), hint: t("it writes the prompt itself"), disabled: !canHandOn(session), why: t("Only while it runs"), run: handOn },
    {
      icon: ScanSearch,
      ai: true,
      label: t("Second opinion"),
      disabled: session.status !== "idle" || session.turnDone == null,
      why: t("Once a turn has finished"),
      run: () => askReview({ kind: "session", session }),
    },
    // What goes to the AI together (user, 2026-12-19): the reference beside handing on and the second opinion
    { icon: Quote, ai: true, label: t("Copy reference for the AI"), hint: t("its files, for the chat"), disabled: session.touched.length === 0, why: t("CodeDeck knows no files this session wrote"), run: () => void navigator.clipboard.writeText(sessionReference(session, mark?.short)) },
  ];
  const copy: MenuItem[] = [
    { icon: ArrowUpRight, label: t("Open in Changes"), hint: t("what it changed"), run: () => openView("changes") },
    ...(card?.startCommand ? [{ icon: Copy, label: t("Copy how it was started"), run: () => void navigator.clipboard.writeText(card.startCommand!) }] : []),
  ];
  const itself: MenuItem[] = [
    // Only on the card: in the conversation its title renames it already, in the head and on the card (user, 2026-12-17)
    ...(onRename ? [{ icon: Pencil, label: t("Rename"), run: onRename }] : []),
    ...(card?.restart && !ended ? [{ icon: RotateCcw, label: t("Restart"), hint: t("same conversation, fresh process"), run: card.restart }] : []),
    ...(move ? [move.item] : []),
    // Finishing ends it in order, so it stands right above ending it plainly (user, 2026-12-17)
    { icon: CheckCheck, label: t("Finish the session…"), hint: t("commit, tidy up, end"), disabled: ended, why: t("Only while it runs"), run: () => setFinishing(true) },
    ...(canStop ? [{ icon: Square, label: t("End the session"), hint: t("its conversation is kept"), run: () => void stopSession(root, session.id, false).catch(fail) }] : []),
    // Not "Clean up": that sounded like the tool's /clear (user, 2026-12-19)
    { icon: Trash2, label: t("Delete conversation history…"), hint: t("and take it off the list"), disabled: !ended, why: t("Once it has ended"), run: () => setCleaning(true) },
    ...(card?.remove ? [{ icon: X, label: t("Remove from list"), disabled: !card.remove.can, why: t("Not while it runs: it comes back by itself with its next step anyway"), run: card.remove.run }] : []),
  ];
  const groups = [work, copy, itself].filter((g) => g.length > 0);
  const items: MenuItem[] = groups.flatMap((g, i) => g.map((item, j) => (i > 0 && j === 0 ? { ...item, divider: true } : item)));
  const dialog = (
    <>
      {cleaning && <CleanUpDialog session={session} onClose={() => setCleaning(false)} />}
      {finishing && <FinishDialog session={session} root={root} onClose={() => setFinishing(false)} />}
    </>
  );
  return { items, move, handOn, handed, finish: () => setFinishing(true), failed, dialog };
}

/** The ⋯ of the session: alone in the head while the side panel is hidden, else in its foot. */
export function SessionMenu({ session, root }: { session: Session; root: string }) {
  const actions = useSessionActions(session, root);
  const menu = useContextMenu();
  return (
    <>
      <MenuButton onOpen={(e) => menu.open(e, "", actions.items)} />
      {menu.element}
      {actions.dialog}
    </>
  );
}

function MenuButton({ onOpen }: { onOpen: (e: React.MouseEvent) => void }) {
  return (
    <button type="button" onClick={onOpen} aria-label={t("More")} title={t("Everything you can do with this session")} className="grid size-7 shrink-0 place-items-center rounded-md border border-line text-slate-300 hover:bg-raised hover:text-slate-50">
      <MoreHorizontal className="size-4" />
    </button>
  );
}

export function WholeSession({ session, root }: { session: Session; root: string }) {
  const work = useUncommitted();
  const reviewed = useReviewed();
  const actions = useSessionActions(session, root);
  const menu = useContextMenu();
  const mine = [...work.files.values()].filter((f) => f.sessions.includes(session.id));
  const seen = mine.filter((f) => reviewed(f.key)).length;
  return (
    <div className="zone-bar shrink-0 border-t border-line bg-panel px-3 py-2.5">
      <p className="mb-1 text-[10.5px] tracking-wider text-slate-500 uppercase">{t("Whole session")}</p>
      <p className="mb-2 text-slate-300">
        {mine.length === 0 ? t("Nothing uncommitted") : t("{files} since the commit · {seen} viewed", { files: plural(mine.length, "file", "files"), seen: `${seen}/${mine.length}` })}
      </p>
      {/* Handing on, finishing and moving it side by side; the rest behind ⋯ */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={!canHandOn(session)}
          onClick={actions.handOn}
          title={t("Asks the session for a prompt with which a fresh session goes on without this context; it waits under Ready to start")}
          className="flex h-7 flex-[1_1_7.5rem] items-center gap-1.5 rounded-md border border-ai/50 bg-ai/[0.1] px-2 text-[12px] text-slate-100 hover:bg-ai/20 disabled:opacity-50"
        >
          <Forward className="size-3.5 shrink-0 text-ai" />
          <span className="whitespace-nowrap">{t("Hand on to a new session")}</span>
        </button>
        <button
          type="button"
          disabled={session.status === "ended"}
          onClick={actions.finish}
          title={t("Leaves its work in order before it ends: a last look, the commit, its throwaway files")}
          className="flex h-7 flex-[1_1_7.5rem] items-center gap-1.5 rounded-md border border-line px-2 text-[12px] text-slate-100 hover:bg-raised disabled:opacity-50"
        >
          <CheckCheck className="size-3.5 shrink-0 text-ok" />
          <span className="whitespace-nowrap">{t("Finish the session…")}</span>
        </button>
        {actions.move && (
          <button
            type="button"
            disabled={actions.move.item.disabled}
            onClick={actions.move.item.run}
            title={actions.move.item.disabled ? actions.move.item.why : String(actions.move.item.hint)}
            className="flex h-7 flex-[1_1_7.5rem] items-center gap-1.5 rounded-md border border-line px-2 text-[12px] text-slate-100 hover:bg-raised disabled:opacity-50"
          >
            {actions.move.toDeck ? <MessagesSquare className="size-3.5 shrink-0 text-ai" /> : <RadioTower className="size-3.5 shrink-0 text-ai" />}
            <span className="whitespace-nowrap">{actions.move.item.label}</span>
          </button>
        )}
        <MenuButton onOpen={(e) => menu.open(e, "", actions.items)} />
      </div>
      <div className="mt-1.5 empty:hidden">
        <FinishingLine session={session} root={root} />
      </div>
      {actions.handed && (
        <p role="status" className="mt-1.5 text-[11px] text-ai">
          {actions.handed === "asked"
            ? t("Asked for its handover: the prompt appears under Ready to start.")
            : t("The request for a handover is in the clipboard: paste it into the session. Its prompt then appears under Ready to start.")}
        </p>
      )}
      {actions.failed && <p className="selectable mt-1.5 text-[11px] text-problem">{actions.failed}</p>}
      {menu.element}
      {actions.dialog}
    </div>
  );
}
