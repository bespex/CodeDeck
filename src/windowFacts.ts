// What the project window knows and many of its parts need: the project shown, its sessions, its git.
// Given once by `App`; parts deep inside (a session card's second opinion, a relay, a handover line)
// take it from here instead of having it passed through every level on the way.

import { createContext, useContext } from "react";
import type { AccountUsage, AssistantState, Handover, HarnessInfo, RepoStatus, Session } from "./backend";
import type { GitView } from "./git";

export interface WindowFacts {
  project: string | null;
  assistant: AssistantState;
  git: GitView;
}

export const WindowFactsContext = createContext<WindowFacts | null>(null);

/** The facts of this project window; only inside `App`. */
function useWindowFacts(): WindowFacts {
  const facts = useContext(WindowFactsContext);
  if (!facts) throw new Error("useWindowFacts outside a project window");
  return facts;
}

/** What a second opinion, a relay or a handover asks about the project, in one piece. */
export function useReviewFacts(): { project: string; sessions: Session[]; handovers: Handover[]; harnesses: HarnessInfo[]; repos: RepoStatus[]; usage: AccountUsage[] } {
  const { project, assistant, git } = useWindowFacts();
  return { project: project ?? "", sessions: assistant.sessions, handovers: assistant.handovers, harnesses: assistant.harnesses, repos: git.repos, usage: assistant.usage };
}
