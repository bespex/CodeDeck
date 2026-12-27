// A conversation shown at a glance: in the overview of all sessions (E32, docs/PROJEKTE-UND-SESSIONS.md) the
// parts of the conversation show its last turn and take an answer. What needs the project (its files, the side
// panel, drafts to look at, mode and model) is not offered there: it leads into the project instead.

import { createContext, useContext } from "react";
import { goToPath } from "../../../namedPath";

export interface Glance {
  /** Opens the session in its project */
  open: () => void;
  /** Opens what it changed, in its project */
  changes: () => void;
  /** Chosen to answer it (Ctrl+.): the field takes the keyboard */
  write: boolean;
}

export const GlanceContext = createContext<Glance | null>(null);

/** Set where a conversation is shown at a glance; `null` in its project. */
export const useGlance = () => useContext(GlanceContext);

/** What a click on a file a session names does: shows it in its project, or opens that project first. */
export function useGoToPath(): typeof goToPath {
  const glance = useGlance();
  return glance ? async () => glance.open() : goToPath;
}
