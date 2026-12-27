// Where one arrives in a project opened from the overview (E32): a view of the deck, or a session in it. As one
// word, `conversation:<session>`, since it also travels to another window, which may only be opening.

import { requestComposerFocus, showSession } from "./talk";
import { showTurnOf } from "./turns";
import { openView, viewAsked, type ViewId } from "./view";

/** The session's conversation, or what it changed. */
export const arrivalAt = (view: "conversation" | "changes", session: string) => `${view}:${session}`;

/** Whether it names a session, which only the project's own window can show. */
export const atSession = (arrival: string) => arrival.includes(":");

export function arrive(arrival: string) {
  viewAsked();
  const at = arrival.indexOf(":");
  if (at < 0) return openView(arrival as ViewId);
  const session = arrival.slice(at + 1);
  if (arrival.startsWith("conversation:")) {
    showSession(session, true);
    // One comes to go on with it: straight into its field
    return requestComposerFocus();
  }
  // Chosen in the sessions column too: that is the one this is about
  showSession(session);
  showTurnOf(session);
}
