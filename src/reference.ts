// References to paste into the chat of an AI session (D29: CodeDeck shows, the chat steers). One
// building block for files, sessions and the plan, so a reference reads the same wherever it is
// copied. The text goes to the AI and is therefore not translated.

import type { Session } from "./backend";

/** A file or folder by its path in the project; with open @ai comments it asks to work through them. */
export function fileReference(path: string, isDir = false, openComments = 0): string {
  const shown = isDir && !path.endsWith("/") ? `${path}/` : path;
  if (openComments <= 0) return shown;
  return `${shown} (work through the open @ai comments in it)`;
}

/** Several entries, one per line. */
export const filesReference = (entries: { path: string; isDir?: boolean }[]) => entries.map((e) => fileReference(e.path, e.isDir)).join("\n");

/** What a session wrote, by its title and the files it touched (newest first). Another session knows
 *  nothing of this name: the files are what it can act on, so without any there is no reference. */
export function sessionReference(s: Pick<Session, "title" | "id" | "touched">, shortName?: string): string {
  const name = s.title ? `"${s.title}"` : `${s.id.slice(0, 8)}`;
  const who = shortName ? `session ${shortName} ${name}` : `session ${name}`;
  const files = [...new Map([...s.touched].sort((a, b) => b.at - a.at).map((t) => [t.path, t])).keys()];
  if (!files.length) return "";
  return `the changes of ${who} in these files (git diff shows what is not committed yet):\n${files.map((f) => `- ${f}`).join("\n")}`;
}

/** A step or task of the plan, by its id and where it stands: the details stay in the file. */
export function planReference(file: string, text: string, stage?: string, id?: string | null): string {
  const what = id ? `${id} in ${file}: ${text}` : `${text} (in ${file})`;
  return stage ? `${what} (stage "${stage}")` : what;
}
