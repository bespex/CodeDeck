// Comments on lines written in Dirq (Qiew docs/ANNOTATE.md, 4): Dirq sends them to the hub, the hub
// to the window of the project the patch belongs to (only for a patch CodeDeck opened there with
// --annotate). Since E6 they go into the file as `@ai` comments over their line, like those written
// at a diff here; changed or withdrawn in Dirq, the comment in the file follows.

import { useEffect } from "react";
import { onDirqComment, removeAiComment, writeAiComment } from "./backend";

/** Dirq's id of a comment → where it was written, to change or take it back. For this window's life. */
const written = new Map<string, { path: string; text: string }>();

/** What went wrong with the last comment from Dirq, for whoever shows it; `null` when it went well. */
let failed: string | null = null;
const listeners = new Set<() => void>();
const tell = (error: string | null) => {
  failed = error;
  listeners.forEach((l) => l());
};
export const dirqCommentError = () => failed;
export function onDirqCommentError(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function useDirqComments() {
  useEffect(
    () =>
      onDirqComment(async ({ id, add }) => {
        try {
          const had = written.get(id);
          if (had) {
            // Changed or withdrawn: the old one out first (gone already when the AI did it)
            written.delete(id);
            await removeAiComment(had.path, had.text).catch(() => {});
          }
          if (!add) return tell(null);
          await writeAiComment(add.path, add.line, add.code, add.text);
          written.set(id, { path: add.path, text: add.text });
          tell(null);
        } catch (e) {
          tell(String(e));
        }
      }),
    [],
  );
}
