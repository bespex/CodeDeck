// Prepared prompts (docs/UMSETZUNG.md, "Prompts vorbereiten"): named prompts written over time, one Markdown
// file each in `.scratch/prompts/` (`prompts.rs`). Listed at the bottom of the session column ("Ready to start");
// one at a time is open in its editor there. Handing one over is copy and paste for now.

import { useCallback, useRef } from "react";
import { onPromptsChanged, promptList, type PreparedPrompt } from "./backend";
import { sharedReader, store } from "./store";
import { shownProject } from "./projectMemory";

type Listed = { prompts: PreparedPrompt[] | null; error: string | null };

/** One reader for every part that shows them (the cards, the Workbench's notice, the start field). */
const listed = sharedReader<Listed>({
  read: () => promptList().then(
    (prompts) => ({ prompts, error: null }),
    (e) => ({ prompts: null, error: String(e) }),
  ),
  wait: 300,
  watch: (again) => onPromptsChanged(again),
});

/** The prepared prompts of the project shown, last changed first; read again when they change on disk. */
export function usePreparedPrompts(): { prompts: PreparedPrompt[] | null; error: string | null; reload: () => void } {
  // Panels are made anew for each project: the one shown when this one was made is its project
  const project = useRef(shownProject() ?? "").current;
  const got = listed(project);
  const reload = useCallback(() => listed.reload(project), [project]);
  return { prompts: got?.prompts ?? null, error: got?.error ?? null, reload };
}

// "Show them" (the Workbench's notice): the prompts ready to start unfold, come into sight and light up
// once. A counter, so asking twice lights up twice.
const wanted = store(0);

export const showReadyPrompts = () => wanted.set((n) => n + 1);

export const useWantedPrompts = (): number => wanted.use();
