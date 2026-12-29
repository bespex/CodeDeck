import { Tooltip, ToolTipBody } from "./Tooltip";
import { currentAssistant } from "../assistant";
import { lastSwitch } from "../projectMemory";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  BookOpen,
  Bug,
  ChevronDown,
  Globe,
  Hand,
  Info,
  Keyboard,
  LayoutDashboard,
  Settings,
  Stethoscope,
  X,
} from "lucide-react";
import { appInfo, diagnostics, openSettings, openUrl, openWelcome, type ProjectInfo, closeWindow } from "../backend";
import { useAttentionSettings } from "../attention";
import { openDialog } from "../dialogs";
import { lang, t } from "../i18n";
import { AttentionChoice, isQuiet, QuietChoice } from "./AttentionChoice";
import { HOME_URL, manualUrl, SOURCE_URL } from "../links";
import { placeOf, usePopover } from "./ProjectHeader";
import { useProjectLook } from "../projectLook";
import { ProjectMark } from "./ProjectMark";
import { useOverview } from "../projects";
import { perfReport } from "../perf";
import { markName, shortNameOf } from "../groups";

/**
 * The header of the session column, which stays in every form of CodeDeck: the project of this window,
 * its mark, name and below it, quiet, where it lives, on the project's colour (user, 2026-11-24: it
 * moved here from the head of the project list). The AI account is in the line below (`AssistantLine`).
 */
export function HeaderBar({ project }: { project: ProjectInfo | null }) {
  const look = useProjectLook(project?.path);
  const [projects] = useOverview();
  const crumbs = project?.crumbs ?? [];
  // The name as the project list shows it, so the window has one name for its project
  const name = (project && shortNameOf(projects, project.path)) ?? crumbs[crumbs.length - 1]?.label ?? project?.root ?? "";
  const color = look ? (look.mark?.color ?? look.color) : null;
  // The project's colour as a gradient that fades out, over a line that fades out a little later
  // (user, 2026-11-28): one look at the top left says which project this is, and the bar no longer
  // outshouts what waits for you, nor reads as the head of the session column only. Stronger since
  // 2026-11-29 (user: at 35 % it melted into the theme): the fill starts at 60 % and fades over the
  // whole width, the line keeps a quarter of its colour at the right end so it runs through
  const fill = color
    ? `linear-gradient(90deg, ${color}, color-mix(in oklab, ${color} 25%, transparent)) bottom / 100% 3px no-repeat, linear-gradient(90deg, color-mix(in oklab, ${color} 60%, var(--color-panel)), var(--color-panel))`
    : undefined;
  return (
    <Tooltip area className="block shrink-0" content={<ToolTipBody says={t("The project shown in this window and where it lives. Below: its AI sessions and your prepared prompts.")} />}>
      {/* 43 px plus the line: the same 44 px as the headers beside it, so their lines meet */}
      <header className={`zone-tabs relative flex h-[44px] shrink-0 items-center gap-2.5 bg-panel pr-3 pl-3 ${fill ? "" : "border-b border-line"}`} style={fill ? { background: fill } : undefined} title={project?.root}>
        {look && <ProjectMark mark={look.mark} color={look.color} name={markName(look.path, look.name)} size={32} shape="bare" ink={color ?? undefined} />}
        {project && (
          <span className="flex min-w-0 flex-col leading-tight">
            <span className="truncate text-[14px] font-semibold text-slate-100">{name}</span>
            <span className="truncate font-mono text-[11px] text-slate-400">{placeOf(project.root)}</span>
          </span>
        )}
      </header>
    </Tooltip>
  );
}

/** A menu hanging at the right end of the bar. */
/** A menu under its button, right-aligned with it. Where that would leave the window (a button near
 *  the left edge, e.g. in the project bar top left), it moves right just as far as needed. */
/** @param up opens upwards; @param fromLeft opens downwards along the left edge (the narrow project bar) */
export function Panel({ children, width = "w-[300px]", up = false, fromLeft = false }: { children: ReactNode; width?: string; up?: boolean; fromLeft?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [shift, setShift] = useState(0);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    // Measured where it stands now; the shift moves it back inside, 4 px from the edge
    const left = r.left - shift;
    setShift(left < 4 ? 4 - left : 0);
  }, []);
  return (
    <div ref={box} role="menu" style={shift ? { transform: `translateX(${shift}px)` } : undefined} className={`surface-overlay absolute z-30 overflow-hidden rounded-lg text-[13px] ${up ? "bottom-full left-0 mb-1" : fromLeft ? "top-full left-0 mt-1" : "top-full right-1.5 mt-1"} ${width}`}>
      {children}
    </div>
  );
}

export const Heading = ({ children }: { children: ReactNode }) => (
  <div className="px-3 pt-2.5 pb-1 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">{children}</div>
);

function Item(props: { icon: ReactNode; label: string; aside?: ReactNode; onClick: () => void; strong?: boolean }) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={props.onClick}
      className={`flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-overlay-hover ${props.strong ? "font-medium text-slate-50" : "text-slate-200"}`}
    >
      <span className="text-slate-400">{props.icon}</span>
      <span className="min-w-0 flex-1 truncate">{props.label}</span>
      {props.aside}
    </button>
  );
}

const Key = ({ children }: { children: string }) => <kbd className="text-[11px] text-slate-500">{children}</kbd>;

/**
 * What one switches in the course of a day, without a dialog; all takes effect at once and is kept
 * for this machine. A dot on the button tells that "do not disturb" is on.
 */
/** At the foot of the project bar, opening upwards; a gear, where one looks for the settings (user, 2026-12-29) */
export function QuickSettings() {
  const menu = usePopover<HTMLDivElement>();
  const [settings] = useAttentionSettings();
  const unusual = isQuiet(settings);
  return (
    <div ref={menu.ref}>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={menu.open}
        title={t("Quick settings and all settings")}
        onClick={() => menu.setOpen(!menu.open)}
        className={`relative flex items-center rounded-md p-1.5 hover:bg-raised hover:text-slate-100 ${menu.open ? "bg-raised text-slate-100" : "text-slate-400"}`}
      >
        <Settings className="size-4" />
        {unusual && <span className="absolute top-1 right-1 size-1.5 rounded-full bg-changed" />}
      </button>
      {menu.open && (
        <Panel up>
          {/* No heading of its own: the button says what it is (user, 2026-12-03) */}
          <div className="h-1.5" />
          <div className="flex items-center gap-2 px-3 py-1 text-slate-200">
            <span className="flex-1">{t("Do not disturb")}</span>
            <QuietChoice />
          </div>
          <Heading>{t("Tell me when I look elsewhere")}</Heading>
          <div className="px-3 pb-1">
            <AttentionChoice />
          </div>
          <div className="mt-1 border-t border-overlay-line p-1">
            <Item
              strong
              icon={<Settings className="size-4" />}
              label={t("All settings…")}
              onClick={() => {
                menu.setOpen(false);
                void openSettings();
              }}
            />
          </div>
        </Panel>
      )}
    </div>
  );
}

/** Everything about CodeDeck itself. */
/** What the backend knows, what this window knows and `extra` from the caller, into the clipboard:
 *  for a bug report or a chat. Also on the start page, without a project. */
export async function copyDiagnostics(extra: string[] = []) {
  const window = `Window: ${innerWidth}×${innerHeight}, language ${lang}, focused ${document.hasFocus()}`;
  await navigator.clipboard.writeText([(await diagnostics()).trimEnd(), ...extra, window, `Web view: ${navigator.userAgent}`, ...perfReport()].join("\n"));
}

/** A new issue on GitHub with the version and system filled in. */
export async function reportProblem() {
  const info = await appInfo();
  const body = `\n\n---\nCodeDeck ${info.version}${info.commit ? ` (${info.commit})` : ""} · ${info.os}`;
  void openUrl(`${SOURCE_URL}/issues/new?body=${encodeURIComponent(body)}`);
}

/** Behind the logo at the top left, where one looks for the menu of an app (user, 2026-12-29).
 *  @param missing essentials the computer check misses: a dot at the logo and at the entry that tells more */
export function AppMenu({ missing }: { missing: string[] }) {
  const menu = usePopover<HTMLDivElement>();
  const [copied, setCopied] = useState(false);
  // What the backend knows, and what only the window knows; for a bug report or a chat
  const copy = async () => {
    const assistant = currentAssistant();
    const count = (status: string) => assistant.sessions.filter((s) => s.status === status).length;
    const sessions = `Sessions: ${assistant.sessions.length} (working ${count("working")}, waiting ${count("waiting")}, idle ${count("idle")}, ended ${count("ended")}), heard: ${assistant.heard}`;
    const found = `Found: ${assistant.found.outside.length} left elsewhere, ${assistant.found.pages.length} pages`;
    const switched = `Last project switch: ${lastSwitch === null ? "none yet" : `${lastSwitch} ms`}`;
    await copyDiagnostics([sessions, found, switched]);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  const run = (action: () => void) => () => {
    menu.setOpen(false);
    action();
  };
  return (
    <div ref={menu.ref} className="relative">
      <button type="button" aria-haspopup="menu" aria-expanded={menu.open} aria-label={t("CodeDeck menu")} title={[t("CodeDeck menu"), missing.length > 0 && t("CodeDeck needs something that is missing: {names}.", { names: missing.join(", ") })].filter(Boolean).join("\n")} onClick={() => menu.setOpen(!menu.open)} className={`group/logo relative flex items-center gap-1 rounded-md py-1 pr-1 pl-1.5 transition-colors hover:bg-raised ${menu.open ? "bg-raised" : ""}`}>
        <img src="/codedeck.svg" alt="" className="size-6 transition-transform duration-150 group-hover/logo:scale-110" />
        <ChevronDown className="size-3 text-slate-400" />
        {missing.length > 0 && <span className="absolute top-0.5 left-7 size-2 rounded-full border border-panel bg-problem" />}
      </button>
      {menu.open && (
        <Panel width="w-[270px]" fromLeft>
          {/* Order and names: user, 2026-11-21; git's commands stay at the status bar and Ctrl+Shift+G */}
          <div className="p-1">
            <Item icon={<Info className="size-4" />} label={t("About CodeDeck")} onClick={run(() => openDialog({ kind: "about" }))} />
            {/* Here too, not only in the quick settings: this is where one looks for it (user, 2026-12-04), as on the start page */}
            <Item icon={<Settings className="size-4" />} label={t("Settings…")} onClick={run(() => void openSettings())} />
          </div>
          <div className="border-t border-overlay-line p-1">
            <Item icon={<Hand className="size-4" />} label={t("Welcome and computer check")} aside={missing.length > 0 && <span className="size-2 rounded-full bg-problem" />} onClick={run(() => void openWelcome())} />
            <Item icon={<LayoutDashboard className="size-4" />} label={t("Tutorial: project window")} onClick={run(() => openDialog({ kind: "windowHelp" }))} />
            <Item icon={<Keyboard className="size-4" />} label={t("Tutorial: keyboard shortcuts")} onClick={run(() => openDialog({ kind: "shortcuts" }))} />
          </div>
          <div className="border-t border-overlay-line p-1">
            <Item icon={<BookOpen className="size-4" />} label={t("Manual")} onClick={run(() => void openUrl(manualUrl()))} />
            <Item icon={<Globe className="size-4" />} label={t("Website")} onClick={run(() => void openUrl(HOME_URL))} />
          </div>
          <div className="border-t border-overlay-line p-1">
            <Item
              icon={<Stethoscope className="size-4" />}
              label={copied ? t("Copied") : t("Copy diagnostics")}
              onClick={() => void copy()}
            />
            <Item icon={<Bug className="size-4" />} label={t("Report a problem…")} onClick={run(() => void reportProblem())} />
          </div>
          {/* Closes the window with its project; the last one leaves the start page */}
          <div className="border-t border-overlay-line p-1">
            <Item icon={<X className="size-4" />} label={t("Close project")} aside={<Key>{`${t("Ctrl")}+W`}</Key>} onClick={run(() => void closeWindow())} />
          </div>
        </Panel>
      )}
    </div>
  );
}
