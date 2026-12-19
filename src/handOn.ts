/**
 * Handing the work on to a fresh session (T124, user 2026-12-17): the session itself writes the prompt
 * a fresh one needs to go on without its full context, as a prepared prompt (`.scratch/prompts/`). It
 * then stands under "Ready to start": started as a new session, or, in the terminal it came from, as the
 * start of the conversation after `/clear` (the hook at the start of a session hands it over, never
 * typed into the terminal).
 */
import type { Session } from "./backend";
import { lang } from "./i18n";
import { say } from "./talk";
import { inLanguage } from "./userLanguage";

/** What the session is asked; it goes to the AI, so it is not translated. */
export const HAND_ON_ASK = `Please write a handover prompt for a fresh session that continues this work without our conversation's context.

Save it as a Markdown file in .scratch/prompts/ of this project, named "Continue <what comes next, in a few words>.md". Write it to the new session directly and make it complete on its own:
- the goal, and how far the work has come
- what was decided and why, including what was tried and dropped
- the files, commands and places that matter, with paths
- the open steps in order, and how to check that each is done
- pitfalls and agreements with me that it has to know
- the language I write in, so that it answers in it; write the prompt in that language too

Do not continue the work yourself. Answer only with the file's path.`;

/** Whether a session's work can be handed on: its tool runs it and takes prompts (live, not ended). */
export function canHandOn(s: Session): boolean {
  return s.status !== "ended" && s.alive !== false;
}

/**
 * Asks the session for its handover. A session in the deck is asked right away (queued while it works);
 * any other gets it through the clipboard, to be pasted where it runs. Says which of the two it was.
 */
export async function askHandOn(s: Session): Promise<"asked" | "copied"> {
  if (s.doors[0] === "deck") {
    await say(s.id, { kind: "prompt", text: inLanguage(lang, HAND_ON_ASK) });
    return "asked";
  }
  await navigator.clipboard.writeText(inLanguage(lang, HAND_ON_ASK));
  return "copied";
}
