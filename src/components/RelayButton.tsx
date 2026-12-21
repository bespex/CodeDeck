// The relay (docs/ARBEITSMODI.md 4): "Relieve" on the card of a session whose account runs out, "Give back"
// on the relief's card once the first account has its allowance again. What is left of planning and
// building at the card (D29); the handover goes through the one `HandoverDialog`.

import { useState } from "react";
import { Repeat } from "lucide-react";
import type { AccountUsage, Session } from "../backend";
import { limitsOf } from "../usage";
import { changesText } from "../changes";
import { gather, GAP } from "../review";
import { lang, t } from "../i18n";
import { inLanguage } from "../userLanguage";
import { HandoverDialog, type HandoverSpec } from "./HandoverDialog";
import { sessionName } from "../assistant";
import { useReviewFacts } from "../windowFacts";


/** Is an account's allowance nearly or wholly used, so that another should take over? */
function tight(usage: AccountUsage[], account: string | null | undefined, now: number, model: string | null): boolean {
  // By how full it is, not by the pace: "too fast" alone is no reason to hand the work on. Only the
  // limits of the session's group of models count, when its account has groups
  return limitsOf(usage.find((u) => u.account === account), now, model).some((l) => l.window.used >= 90);
}

/**
 * The relay (docs/ARBEITSMODI.md 4): "Relieve" on the card of a session whose account runs out,
 * another account goes on with what it was asked, what it said and what is not committed; "Give
 * back" on the relief's card once the first account has its allowance again.
 */
export function RelayButton({ session, onError }: { session: Session; onError: (e: unknown) => void }) {
  const { repos, usage, ...facts } = useReviewFacts();
  const props = { ...facts, onError };
  const [spec, setSpec] = useState<HandoverSpec | null>(null);
  const now = Date.now();
  const relieved = props.handovers.filter((h) => h.kind === "relieve" && (h.to === session.id || h.to === session.place?.launched)).sort((a, b) => b.at - a.at)[0];
  const original = relieved?.from ? props.sessions.find((s) => s.id === relieved.from && s.status !== "ended") : undefined;
  const back = !!original && !tight(usage, original.account, now, original.model);
  const relieve = !relieved && session.status !== "ended" && session.role !== "reviewer" && session.role !== "planner" && tight(usage, session.account, now, session.model);
  if (!back && !relieve) return null;
  const open = () =>
    void gather(props.project, { kind: "session", session }, "uncommitted", repos, props.sessions)
      .then((got) => {
        const who = `the session "${sessionName(session)}"`;
        const asked = got.asked.find((a) => a.who === sessionName(session))?.prompts ?? [];
        const report = got.reports.find((r) => r.id === session.id)?.text ?? session.report;
        const extra = relayText(who, asked, report ?? null, got.refs.length ? changesText(got.refs) : "");
        setSpec(back && original ? giveBackSpec(session, original, extra) : relieveSpec(session, extra));
      })
      .catch(props.onError);
  return (
    <span className="shrink-0" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        onClick={open}
        title={back ? t("Its allowance is there again: give the work back") : t("Its allowance runs out: let another account go on with this work")}
        className="flex h-[20px] items-center gap-1 rounded px-1.5 text-[11.5px] font-medium text-slate-300 hover:bg-raised hover:text-slate-50"
      >
        <Repeat className="size-3.5 shrink-0 text-ai" />
        <span className="hidden @[17rem]/card:inline">{back ? t("Give back") : t("Relieve")}</span>
      </button>
      {spec && <HandoverDialog spec={spec} harnesses={props.harnesses} project={props.project} onError={props.onError} onClose={() => setSpec(null)} />}
    </span>
  );
}

/** What a relief needs, for the request (English): what was asked, what it said, what is not committed. */
function relayText(who: string, asked: string[], report: string | null, changes: string): string {
  const parts = [`You take over the work of ${who}. Go on from where it stands; do not redo what is done.`];
  if (asked.length) parts.push("", `What ${who} was asked, its prompts word for word, oldest first:`, "", ...asked.flatMap((p, i) => [`${i + 1}.`, ...p.split("\n").map((l) => `> ${l}`), ""]));
  if (report) parts.push("", `What ${who} said last:`, "", ...report.split("\n").map((l) => `> ${l}`));
  if (changes) parts.push("", changes);
  parts.push("", "If the project has a plan (ROADMAP.md, TODO.md), it says what comes next.");
  return inLanguage(lang, parts.join("\n"));
}

/** Another account takes over the work of a session whose allowance runs out. */
function relieveSpec(session: Session, extra: string): HandoverSpec {
  const who = sessionName(session);
  return {
    kind: "relieve",
    role: "relief",
    readOnly: false,
    heading: t("Relieve “{who}”", { who }),
    subject: who,
    sessionTitle: "{subject}",
    from: session.id,
    template: [t("Take over this work: the session “{who}” runs out of its allowance.", { who }), "", `${t("The next step:")} ${GAP}`].join("\n"),
    extra,
    // A new session in another account: a running one is busy with its own work
    running: [],
    newSession: true,
    avoid: session.account,
  };
}

/** The relieved session takes its work back once its allowance is there again. */
function giveBackSpec(relief: Session, original: Session, extra: string): HandoverSpec {
  const who = sessionName(original);
  return {
    kind: "giveBack",
    role: "",
    readOnly: false,
    heading: t("Give the work back to “{who}”", { who }),
    subject: who,
    sessionTitle: "{subject}",
    from: relief.id,
    template: [t("Take your work back: “{relief}” went on with it while your allowance was used up.", { relief: sessionName(relief) }), "", `${t("The next step:")} ${GAP}`].join("\n"),
    extra,
    running: [original],
    newSession: false,
  };
}
