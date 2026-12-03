import { t } from "../i18n";

/** A role's name in the interface (planner and builder only on sessions started before D29). */
export const roleName = (role: string) => ({ reviewer: t("Reviewer"), planner: t("Planner"), builder: t("Builder"), relief: t("Relief") })[role] ?? role;

/** What a session in a role does while it works: the state in its own words ("Reviewer" · "reviews"). */
export const roleWorking = (role: string) => ({ reviewer: t("reviews"), planner: t("plans"), builder: t("builds"), relief: t("working") })[role] ?? t("working");

/** A session's role as a chip beside its state (docs/ARBEITSMODI.md 5): no colour of its own. */
export function RoleChip({ role, className = "" }: { role: string; className?: string }) {
  return <span className={`shrink-0 rounded-full border border-line px-2 py-px text-[11px] font-medium text-slate-300 ${className}`}>{roleName(role)}</span>;
}
