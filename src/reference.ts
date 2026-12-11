// References to paste into the chat of an AI session (D29: CodeDeck shows, the chat steers). One
// building block for files, sessions and the plan, so a reference reads the same wherever it is
// copied. The text goes to the AI and is therefore not translated.

import type { Session } from "./backend";
import { shortId } from "./assistant";

/** A file or folder by its path in the project. */
export function fileReference(path: string, isDir = false): string {
  return isDir && !path.endsWith("/") ? `${path}/` : path;
}

/** At most this many comments are named one by one; the AI finds the rest in the files. */
const NAMED = 30;

/**
 * "Reference with comments" (E6, T28): a file or folder with the open `@ai` comments in it, each by
 * its line, and what to do with them; the comments themselves are the instructions. In English, as
 * everything the AI gets. Without open comments, the plain reference.
 */
export function commentsReference(path: string, isDir: boolean, open: { path: string; line: number; text: string }[]): string {
  const shown = fileReference(path, isDir);
  if (open.length === 0) return shown;
  const where = (m: { path: string; line: number }) => (isDir ? `${m.path}:${m.line}` : `line ${m.line}`);
  const lines = open.slice(0, NAMED).map((m) => `- ${where(m)}: ${m.text}`);
  if (open.length > NAMED) lines.push(`- and ${open.length - NAMED} more`);
  const count = open.length === 1 ? "the open @ai comment" : `the ${open.length} open @ai comments`;
  return [
    `${shown}: work through ${count} in it. A comment that begins with \`@ai\` is an instruction at its place; in Markdown and HTML it is about the block or element that follows it, and one inside a table cell marked \`[zeile]\` or \`[spalte]\` about that table row or column. Do what it asks, then delete the comment; leave one in place if you are unsure, and say why.`,
    ...lines,
  ].join("\n");
}

/** Several entries, one per line. */
export const filesReference = (entries: { path: string; isDir?: boolean }[]) => entries.map((e) => fileReference(e.path, e.isDir)).join("\n");

/** What a session wrote, by its title and the files it touched (newest first). Another session knows
 *  nothing of this name: the files are what it can act on, so without any there is no reference. */
export function sessionReference(s: Pick<Session, "title" | "id" | "touched">, shortName?: string): string {
  const name = s.title ? `"${s.title}"` : shortId(s.id);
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
