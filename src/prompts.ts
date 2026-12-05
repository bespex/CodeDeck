// Prepared prompts (docs/UMSETZUNG.md, "Prompts vorbereiten"): named prompts written over time, one Markdown
// file each in `.scratch/prompts/` (`prompts.rs`). Listed at the bottom of the session column ("Ready to start");
// one at a time is open in its editor there. Handing one over is copy and paste for now.

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { onPromptsChanged, promptList, type PreparedPrompt } from "./backend";

/** The prepared prompts, last changed first; read again when they change on disk. */
export function usePreparedPrompts(): { prompts: PreparedPrompt[] | null; error: string | null; reload: () => void } {
  const [prompts, setPrompts] = useState<PreparedPrompt[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(() => {
    promptList()
      .then((list) => {
        setPrompts(list);
        setError(null);
      })
      .catch((e) => setError(String(e)));
  }, []);
  useEffect(() => {
    reload();
    let timer: ReturnType<typeof setTimeout>;
    const stop = onPromptsChanged(() => {
      clearTimeout(timer);
      timer = setTimeout(reload, 300);
    });
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [reload]);
  return { prompts, error, reload };
}

// "Show them" (the Workbench's notice): the prompts ready to start unfold, come into sight and light up
// once. A counter, so asking twice lights up twice.
let wanted = 0;
const wantedListeners = new Set<() => void>();

export function showReadyPrompts() {
  wanted += 1;
  wantedListeners.forEach((l) => l());
}

export function useWantedPrompts(): number {
  return useSyncExternalStore(
    (l) => (wantedListeners.add(l), () => void wantedListeners.delete(l)),
    () => wanted,
  );
}
