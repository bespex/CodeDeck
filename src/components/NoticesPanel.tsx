import { Check, ChevronDown, ChevronRight, Minus, X } from "lucide-react";
import type { AssistantState, Capabilities } from "../backend";
import { projectHarness, shortId, useSessionMarks } from "../assistant";
import { LOCALE, t } from "../i18n";
import { noticesOf, useJournal } from "../timeline";
import { useFold } from "./blocks";
import type { ViewId } from "../view";
import type { GitView } from "../git";
import { GitInitButton, lacksGit, WhyGit } from "./GitInit";
import { usePlatform } from "../platform";
import { PlatformFacts, platformFacts } from "./PlatformFacts";
import { useEscape } from "./DialogFrame";

/** Two tips for what is open: what is easy to miss in this view, not what the heading already says. */
const tips = (view: ViewId, tool: string): string[] =>
  ({
    conversation: [
      t("A session started in the deck is led from here; one in a terminal stays there. The sign on its card says where it lives."),
      t("A name in backticks that reads like a path is a link: it shows the file in the file list."),
    ],
    activity: [
      t("Before {tool} writes, CodeDeck saves a snapshot. Under Changes, Earlier states, a click on it shows what changed since and takes you back.", { tool }),
      t("The timeline shows when each AI session worked and when it waited for you. Point at a block to see the prompt."),
    ],
    changes: [
      t("Copy a reference to a file or a session and paste it into the chat of {tool}.", { tool }),
      t("A comment on a line of a diff goes into the file as an @ai comment. Ask {tool} to take care of the comments in that file.", { tool }),
    ],
    workbench: [
      t("The scratch folder is ignored by Git. Drag a file onto a folder in the file list when it becomes a result."),
      t("Drag a task in the plan to change its place in ROADMAP.md; “Next up” above the tabs follows."),
    ],
  })[view];

/** Everything a tool could do with CodeDeck, and whether this one can: so one sees what it cannot, too. */
function abilities(c: Capabilities): { label: string; can: boolean; note?: string }[] {
  return [
    { label: t("Live status: working, waiting, done"), can: c.liveStatus },
    { label: t("Snapshots before it writes"), can: c.beforeWrite },
    { label: t("Start rules for every new AI session"), can: c.startRules },
    { label: t("Earlier sessions from its logs"), can: c.pastSessions },
    { label: t("How much of the allowance is used"), can: c.usage },
    { label: t("Start and continue AI sessions from CodeDeck"), can: c.launch },
    { label: t("Join AI sessions it keeps in the background"), can: c.background },
    { label: t("Open an AI session in its desktop app"), can: c.desktop },
  ];
}

const Heading = ({ children }: { children: string }) => (
  <div className="text-[11px] font-semibold tracking-wider text-slate-300 uppercase">{children}</div>
);

/**
 * What would cost space elsewhere, hanging over the right of the deck: the latest events in
 * words, two tips for the open view, and what each tool can do with CodeDeck.
 */
export function NoticesPanel({ assistant, git, view, onClose }: { assistant: AssistantState; git: GitView; view: ViewId; onClose: () => void }) {
  const marks = useSessionMarks();
  const lines = useJournal(assistant);
  const tool = projectHarness(assistant).shortName;
  const who = (id: string) => marks.of(id)?.title ?? t("session {id}", { id: shortId(id) });
  const notices = noticesOf(lines, who);
  const tools = useFold("notices.tools", true);
  const Fold = tools.open ? ChevronDown : ChevronRight;
  const hints = useFold("notices.hints", true);
  const HintsFold = hints.open ? ChevronDown : ChevronRight;
  const machine = usePlatform();
  // Open by itself while something is missing: that is why a button is not there
  const machineFold = useFold("notices.machine", platformFacts(machine).some((f) => !f.ok));
  const MachineFold = machineFold.open ? ChevronDown : ChevronRight;
  useEscape(onClose);
  return (
    <aside
      aria-label={t("Notices and tips")}
      className="surface-overlay absolute inset-y-0 right-0 z-20 flex w-[380px] max-w-full flex-col gap-4 overflow-y-auto border-l border-overlay-line p-4 text-[13px] text-slate-200"
    >
      <div className="flex items-center gap-2">
        <h2 className="text-[15px] font-semibold text-slate-50">{t("Notices and tips")}</h2>
        <button type="button" aria-label={t("Close")} onClick={onClose} className="ml-auto rounded-md p-1.5 text-slate-300 hover:bg-overlay-hover">
          <X className="size-4" />
        </button>
      </div>
      <div className="flex flex-col gap-1.5">
        <button type="button" aria-expanded={hints.open} onClick={hints.toggle} className="-ml-1 flex items-center gap-1 self-start rounded px-1 text-left hover:bg-overlay-hover">
          <HintsFold className="size-3.5 text-slate-400" />
          <Heading>{t("Good to know here")}</Heading>
        </button>
        {tips(view, tool).map((text) => (
          // Folded: one line each, the start of the text says what it is about
          <div key={text} className={`rounded-md bg-panel px-2.5 py-2 ${hints.open ? "" : "truncate text-slate-300"}`} title={hints.open ? undefined : text}>
            {text}
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-1.5">
        <Heading>{t("What happened")}</Heading>
        {notices.length === 0 ? (
          <p className="text-slate-400">{t("Nothing yet today.")}</p>
        ) : (
          notices.map((n, i) => (
            <div key={i} className="flex gap-2.5">
              <span className="w-10 shrink-0 text-slate-400 tabular-nums">{new Date(n.at).toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" })}</span>
              <span className="min-w-0 text-slate-50">{n.text}</span>
            </div>
          ))
        )}
      </div>
      <div className="flex flex-col gap-1.5">
        <button type="button" aria-expanded={tools.open} onClick={tools.toggle} className="-ml-1 flex items-center gap-1 self-start rounded px-1 text-left hover:bg-overlay-hover">
          <Fold className="size-3.5 text-slate-400" />
          <Heading>{t("What each coding agent can do with CodeDeck")}</Heading>
        </button>
        {tools.open &&
          assistant.harnesses.map((h) => (
            <div key={h.id} className="flex flex-col gap-0.5">
              <div className="text-slate-50">{h.name}</div>
              {abilities(h.capabilities).map((a) => (
                <div key={a.label} className={`flex items-center gap-2 text-[12px] ${a.can ? "text-slate-200" : "text-slate-400"}`}>
                  {a.can ? <Check className="size-3.5 shrink-0 text-added" /> : a.note ? <Minus className="size-3.5 shrink-0 text-changed" /> : <X className="size-3.5 shrink-0 text-slate-500" />}
                  <span>{a.label}</span>
                  {a.note && <span className="text-slate-400">· {a.note}</span>}
                </div>
              ))}
            </div>
          ))}
      </div>
      <div className="flex flex-col gap-1.5">
        <button type="button" aria-expanded={machineFold.open} onClick={machineFold.toggle} className="-ml-1 flex items-center gap-1 self-start rounded px-1 text-left hover:bg-overlay-hover">
          <MachineFold className="size-3.5 text-slate-400" />
          <Heading>{t("Detected on this computer")}</Heading>
        </button>
        {machineFold.open && <PlatformFacts platform={machine} />}
      </div>
      {lacksGit(git) && (
        <div className="flex flex-col gap-1.5">
          <Heading>{t("This folder has no git repository")}</Heading>
          <div className="flex flex-col gap-2 rounded-md bg-panel px-2.5 py-2">
            <WhyGit tool={tool} />
            <GitInitButton git={git} className="flex items-center gap-1.5 self-start rounded-md bg-raised px-2 py-1 font-medium text-slate-100 hover:bg-overlay-hover" />
          </div>
        </div>
      )}
    </aside>
  );
}
