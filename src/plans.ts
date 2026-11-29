// Planning and building (docs/ARBEITSMODI.md 3, U12.6): a planner specifies a feature (the what,
// with acceptance criteria), the builder checks the specification, then plans and builds it, and
// the planner accepts the work against its criteria. Every step is a handover; here are the
// requests they offer, in the user's language, each with a gap only the user can fill.

import type { Handover, Session } from "./backend";
import { GAP } from "./review";
import { t } from "./i18n";
import type { HandoverSpec } from "./components/HandoverDialog";

/** Sessions that run and can take a handover now, the given ones first. */
export function running(sessions: Session[], first: (string | null | undefined)[] = []): Session[] {
  const alive = sessions.filter((s) => s.status !== "ended" && s.capabilities.liveStatus);
  const head = first.flatMap((id) => alive.filter((s) => s.id === id));
  return [...head, ...alive.filter((s) => !head.includes(s))];
}

/** Plan a feature: a new planner, only reading. */
export function planSpec(sessions: Session[]): HandoverSpec {
  return {
    kind: "plan",
    role: "planner",
    readOnly: true,
    heading: t("Plan a feature"),
    subject: null,
    sessionTitle: t("Plan: {subject}"),
    from: null,
    template: [`${t("Plan this feature:")} ${GAP}`, "", `${t("Who it is for, and why:")} ${GAP}`].join("\n"),
    extra: "Write the functional specification as your role from CodeDeck says: the what with acceptance criteria K1, K2, …, not the how.",
    running: running(sessions).filter((s) => s.role === "planner"),
    newSession: true,
  };
}

/** The builder checks a specification before anything is built. */
export function checkPlanSpec(planner: Session, specFile: string, subject: string, sessions: Session[]): HandoverSpec {
  return {
    kind: "checkPlan",
    role: "builder",
    readOnly: true,
    heading: t("Let the plan be checked: {subject}", { subject }),
    subject,
    sessionTitle: t("Build: {subject}"),
    from: planner.id,
    template: [t("Check this specification before anything is built: what is unclear, contradictory, not feasible as asked or missing?"), "", `${t("Look closely at:")} ${GAP}`].join("\n"),
    extra: `The specification: \`${specFile}\`. Do not build anything yet: only say what you find, as ## Checked, ## Findings and ## Verdict.`,
    running: running(sessions).filter((s) => s.id !== planner.id && s.role !== "reviewer" && s.role !== "planner"),
    newSession: true,
  };
}

/** The builder builds what the specification says, planning the implementation itself. */
export function buildSpec(planner: Session, specFile: string, subject: string, sessions: Session[], builder?: string): HandoverSpec {
  return {
    kind: "build",
    role: "builder",
    readOnly: false,
    heading: t("Let it be built: {subject}", { subject }),
    subject,
    sessionTitle: t("Build: {subject}"),
    from: planner.id,
    template: [t("Build the feature as specified. Plan the implementation yourself, in the project's style."), "", `${t("Also:")} ${GAP}`].join("\n"),
    extra: `The specification: \`${specFile}\`. At the end, list each acceptance criterion K1, K2, … and how it is met, or why not.`,
    running: running(sessions, [builder]).filter((s) => s.id !== planner.id && s.role !== "reviewer" && s.role !== "planner"),
    newSession: true,
  };
}

/** The planner accepts the builder's work against its criteria. */
export function acceptSpec(builder: Session, planner: Session, specFile: string, subject: string, changes: string): HandoverSpec {
  return {
    kind: "accept",
    role: "planner",
    readOnly: true,
    heading: t("Let it be accepted: {subject}", { subject }),
    subject,
    sessionTitle: t("Plan: {subject}"),
    from: builder.id,
    template: [t("Check the work against each acceptance criterion of your specification."), "", `${t("Look closely at:")} ${GAP}`].join("\n"),
    extra: `The specification: \`${specFile}\`.\n\n${changes}`,
    running: [planner],
    newSession: false,
  };
}

/** The build handover a session took, if any: for "Let it be accepted" on its card. */
export function buildOf(session: Session, handovers: Handover[]): Handover | undefined {
  return handovers.filter((h) => h.kind === "build" && (h.to === session.id || h.to === session.place?.launched)).sort((a, b) => b.at - a.at)[0];
}

/** The specification a planner's handover left: its kept result, else its request (the plan to make). */
export const specFileOf = (h: Handover) => h.result ?? h.file;
