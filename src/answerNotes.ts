/**
 * Comments on an answer, made in Marq (user, 2026-12-17): the answer of a turn shown live there may be commented
 * block by block, and each comment comes back here (`marq_comment`, hub.rs). They wait above the field of the
 * session's conversation and go out with the next prompt, each as the quoted block with the remark under it.
 * Removed or changed in Marq, they follow. Held per window; what is not sent is gone with it, as a draft is.
 */
import { useEffect } from "react";
import { onMarqComment } from "./backend";
import { store } from "./store";

export interface AnswerNote {
  id: string;
  session: string;
  /** Index of the turn whose answer it is about */
  turn: number;
  line: number;
  quote: string;
  text: string;
}

const notes = store<AnswerNote[]>([]);

/** Listens for comments from Marq, once per window (`App`). */
export function useAnswerNotesReader() {
  useEffect(
    () =>
      onMarqComment((c) => {
        const at = c.doc.lastIndexOf(":");
        const session = c.doc.slice(0, at);
        const turn = Number(c.doc.slice(at + 1));
        notes.set((all) => {
          const rest = all.filter((n) => n.id !== c.id);
          return c.add && session && Number.isFinite(turn) ? [...rest, { id: c.id, session, turn, ...c.add }] : rest;
        });
      }),
    [],
  );
}

/** The comments waiting for a session's next prompt, in the order they came. */
export const useAnswerNotes = (session: string) => notes.use().filter((n) => n.session === session);

/** Takes one out: removed here, it does not go with the prompt (Marq still shows it). */
export const dropAnswerNote = (id: string) => notes.set((all) => all.filter((n) => n.id !== id));

/** Takes a session's comments out once they went with a prompt. */
export const sentAnswerNotes = (session: string) => notes.set((all) => all.filter((n) => n.session !== session));

/** The comments as the AI reads them, before the prompt; not translated, it goes to the AI. */
export function notesText(list: AnswerNote[]): string {
  const byTurn = new Map<number, AnswerNote[]>();
  for (const n of list) byTurn.set(n.turn, [...(byTurn.get(n.turn) ?? []), n]);
  return [...byTurn]
    .sort(([a], [b]) => a - b)
    .map(([turn, list]) => [`My comments on your answer in turn ${turn + 1}:`, ...list.map((n) => `${quoted(n.quote)}\n\n${n.text}`)].join("\n\n"))
    .join("\n\n");
}

const quoted = (text: string) =>
  text
    .split("\n")
    .map((line) => (line ? `> ${line}` : ">"))
    .join("\n");
