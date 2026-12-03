// The project bar (E8, docs/ENTSCHLACKEN.md 2): a narrow column of the projects one keeps at hand. A right
// click on a free place of it lists every project in its groups (search, pin, "Manage projects…"; user,
// 2026-12-03: no button for it); the bar holds the pinned projects with mark and short name, and under a line, for a while, the projects that are not pinned but report: a session asks or
// finished a turn nobody looked at yet; the project this window shows stands there too while shown.
// Window title, taskbar and desktop notice still tell as before.

import { BAR_HEIGHT } from "./StatusBar";
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { ListTree, Pin, PinOff, Search } from "lucide-react";
import { machineSettings, setMachineSetting, setProject, type OverviewProject } from "../backend";
import { needsYou, useNow, waitsForYou } from "../attention";
import { ProjectMark, recentOf, relevant, statusOf, useOverview, type InWindow } from "./OverviewApp";
import { nameIn, sectionsOf, shortNameOf } from "../groups";
import { useContextMenu } from "./ContextMenu";
import { QuickSettings } from "./HeaderBar";
import { plural, t } from "../i18n";

const HEADING = "px-1.5 pt-1 pb-0.5 text-[10px] font-semibold tracking-wider text-slate-500 uppercase";

/** What a project tells the bar: how many sessions ask, whether a finished turn waits to be seen. */
function reportOf(p: OverviewProject, now: number): { asks: number; done: boolean } {
  const sessions = (p.state?.sessions ?? []).filter((s) => relevant(s, now) && waitsForYou(s, now));
  return { asks: sessions.filter((s) => needsYou(s) === "asks").length, done: sessions.some((s) => needsYou(s) === "done") };
}

/** Pins once, the first time the bar is there: the projects shown last (user, 2026-12-03: "the last three"). */
const PINS_STARTED = "projectPins";
let pinsChecked = false;
function usePinsStarted(projects: OverviewProject[]) {
  useEffect(() => {
    if (pinsChecked || projects.length === 0) return;
    pinsChecked = true;
    void machineSettings().then((m) => {
      if (m[PINS_STARTED] || projects.some((p) => p.pinned)) return void setMachineSetting(PINS_STARTED, true);
      const first = recentOf(projects, null).slice(0, 3);
      void Promise.all(first.map((p) => setProject(p.path, "pinned", true))).then(() => setMachineSetting(PINS_STARTED, true));
    });
  }, [projects]);
}

export function ProjectBar({ inWindow, onManage }: { inWindow: InWindow; onManage: () => void }) {
  const [projects] = useOverview();
  const now = useNow();
  usePinsStarted(projects);
  // Where the list of every project opens: at a right click on a free place of the bar (user, 2026-12-03)
  const [picking, setPicking] = useState<{ x: number; y: number } | null>(null);
  const menu = useContextMenu();
  const pinned = projects.filter((p) => p.pinned);
  const passing = projects.filter((p) => {
    if (p.pinned) return false;
    const r = reportOf(p, now);
    return p.path === inWindow.current || r.asks > 0 || r.done;
  });
  const nameOf = (p: OverviewProject) => shortNameOf(projects, p.path) ?? p.name;
  const entry = (p: OverviewProject, passingBy: boolean) => (
    <BarEntry
      key={p.path}
      project={p}
      name={nameOf(p)}
      shown={inWindow.current === p.path}
      passing={passingBy}
      report={reportOf(p, now)}
      onOpen={(newWindow) => inWindow.onOpen(p.path, newWindow)}
      onMenu={(e) =>
        menu.open(e, p.name, [
          { icon: p.pinned ? PinOff : Pin, label: p.pinned ? t("Unpin from the bar") : t("Pin to the bar"), run: () => void setProject(p.path, "pinned", !p.pinned) },
          { label: t("Open in a new window"), run: () => inWindow.onOpen(p.path, true) },
          { icon: ListTree, label: t("Manage projects…"), divider: true, run: onManage },
        ])
      }
    />
  );
  return (
    <div
      data-project-bar
      title={t("Right click on a free place: all projects")}
      onContextMenu={(e) => (e.preventDefault(), setPicking({ x: e.clientX, y: e.clientY }))}
      className="flex min-h-0 w-full flex-1 flex-col items-center"
    >
      {picking && <Picker at={picking} projects={projects} inWindow={inWindow} onManage={onManage} onClose={() => setPicking(null)} />}
      <ul className="flex min-h-0 w-full flex-1 flex-col items-center gap-1 overflow-y-auto pt-1.5 pb-2 [scrollbar-width:none]">
        {pinned.map((p) => entry(p, false))}
        {passing.length > 0 && (
          <>
            <li aria-hidden className="my-1 w-6 border-t border-line" />
            {passing.map((p) => entry(p, true))}
          </>
        )}
      </ul>
      {/* A small toolbar at the foot of the bar (user, 2026-12-03): the quick settings, opening upwards. Inside
          the bar, so a right click here opens every project too, when the bar is full */}
      <div className={`zone-bar flex ${BAR_HEIGHT} w-full shrink-0 items-center justify-center border-t border-line bg-panel`}>
        <div className="relative">
          <QuickSettings below />
        </div>
      </div>
      {menu.element}
    </div>
  );
}

function BarEntry(props: {
  project: OverviewProject;
  name: string;
  shown: boolean;
  passing: boolean;
  report: { asks: number; done: boolean };
  onOpen: (newWindow: boolean) => void;
  onMenu: (e: React.MouseEvent) => void;
}) {
  const { project: p, report } = props;
  const told = report.asks ? t("{n} asking", { n: report.asks }) : report.done ? t("A turn is done") : null;
  const why = props.passing && !props.shown ? t("Not pinned: here until you looked at it") : props.passing ? t("Not pinned: here while it is shown") : null;
  return (
    <li className="w-full px-1">
      <button
        type="button"
        title={[p.name, told, why, t("Show it here · Ctrl+click or middle click: in a new window")].filter(Boolean).join("\n")}
        onClick={(e) => props.onOpen(e.ctrlKey || e.metaKey)}
        onAuxClick={(e) => e.button === 1 && props.onOpen(true)}
        onContextMenu={props.onMenu}
        className={`flex w-full flex-col items-center gap-0.5 rounded-md px-0.5 pt-1 pb-0.5 ${props.shown ? "project-shown bg-raised" : "hover:bg-raised/60"}`}
      >
        <span className={`relative flex size-8 items-center justify-center rounded-md ${props.shown ? "ring-2 ring-brand" : ""} ${props.passing ? "outline-1 outline-offset-1 outline-slate-500 outline-dashed" : ""}`}>
          <ProjectMark project={p} size={24} />
          {report.asks > 0 && (
            <span className="absolute -top-1 -right-1 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-changed px-0.5 text-[9px] leading-none font-bold text-[#14161a]">
              {Math.min(report.asks, 99)}
            </span>
          )}
          {!report.asks && report.done && <span className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-panel bg-added" />}
        </span>
        <span className={`w-full truncate text-center text-[10px] leading-3 ${props.shown ? "text-slate-100" : "text-slate-400"}`}>{props.name}</span>
      </button>
    </li>
  );
}

/** Every project, in its groups as in the list, with search; a click shows it, the pin keeps it in the bar. */
function Picker({ at: where, projects, inWindow, onManage, onClose }: { at: { x: number; y: number }; projects: OverviewProject[]; inWindow: InWindow; onManage: () => void; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const now = useNow();
  const needle = query.trim().toLowerCase();
  const found = useMemo(() => projects.filter((p) => !needle || p.name.toLowerCase().includes(needle) || p.path.toLowerCase().includes(needle)), [projects, needle]);
  // In the groups of the list (folders of projects), as before (user, 2026-12-03); the pin tells the pinned
  const sections = sectionsOf(found);
  const order = sections.flatMap((x) => x.items);
  // At the click, kept inside the window
  const [place, setPlace] = useState({ left: where.x, top: where.y });
  useLayoutEffect(() => {
    const r = box.current?.getBoundingClientRect();
    if (!r) return;
    setPlace({ left: Math.max(4, Math.min(where.x, window.innerWidth - r.width - 4)), top: Math.max(4, Math.min(where.y, window.innerHeight - r.height - 4)) });
  }, [where.x, where.y]);
  useEffect(() => {
    setAt(0);
  }, [needle]);
  // A click outside closes it, and Escape wherever the focus is (user, 2026-12-03)
  useEffect(() => {
    const away = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && onClose();
    const escape = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("mousedown", away);
    window.addEventListener("keydown", escape, true);
    return () => {
      window.removeEventListener("mousedown", away);
      window.removeEventListener("keydown", escape, true);
    };
  }, [onClose]);
  useLayoutEffect(() => {
    box.current?.querySelector<HTMLElement>(`[data-at="${at}"]`)?.scrollIntoView({ block: "nearest" });
  }, [at]);
  const open = (p: OverviewProject, newWindow: boolean) => {
    onClose();
    inWindow.onOpen(p.path, newWindow);
  };
  const keys = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown") (e.preventDefault(), setAt((i) => Math.min(order.length - 1, i + 1)));
    else if (e.key === "ArrowUp") (e.preventDefault(), setAt((i) => Math.max(0, i - 1)));
    else if (e.key === "Enter" && order[at]) open(order[at], e.ctrlKey || e.metaKey);
  };
  const sectionOf = (p: OverviewProject) => sections.find((x) => x.items.includes(p))?.group ?? null;
  const row = (p: OverviewProject) => {
    const i = order.indexOf(p);
    const sessions = (p.state?.sessions ?? []).filter((s) => relevant(s, now));
    const r = reportOf(p, now);
    const state = r.asks ? statusOf(sessions.find((s) => needsYou(s) === "asks")!) : r.done ? { word: t("done"), className: "text-added" } : sessions.length ? { word: plural(sessions.length, "session"), className: "text-slate-500" } : null;
    return (
      <li key={p.path}>
        <div
          role="option"
          aria-selected={i === at}
          data-at={i}
          tabIndex={-1}
          onMouseEnter={() => setAt(i)}
          onClick={(e) => open(p, e.ctrlKey || e.metaKey)}
          title={p.path}
          className={`group flex h-8 cursor-pointer items-center gap-2 rounded-md px-1.5 ${i === at ? "bg-overlay-hover" : ""} ${inWindow.current === p.path ? "text-slate-100" : "text-slate-300"}`}
        >
          <ProjectMark project={p} size={18} />
          <span className="min-w-0 flex-1 truncate">{nameIn(p.name, sectionOf(p))}</span>
          <button
            type="button"
            aria-label={p.pinned ? t("Unpin from the bar") : t("Pin to the bar")}
            title={p.pinned ? t("Unpin from the bar") : t("Pin to the bar")}
            onClick={(e) => (e.stopPropagation(), void setProject(p.path, "pinned", !p.pinned))}
            className={`shrink-0 rounded p-1 hover:bg-raised ${p.pinned ? "text-slate-300" : "text-slate-600 opacity-0 group-hover:opacity-100 group-aria-selected:opacity-100"}`}
          >
            <Pin className="size-3.5" />
          </button>
          {/* A column of its own, so the pins before it stand on one line (user, 2026-12-03) */}
          <span className={`w-[72px] shrink-0 truncate text-right text-[11px] ${state?.className ?? ""}`}>{state?.word}</span>
        </div>
      </li>
    );
  };
  return (
    <div ref={box} role="dialog" aria-label={t("All projects")} style={place} className="surface-overlay fixed z-50 flex max-h-[70vh] w-80 flex-col rounded-lg p-1.5 text-[13px]">
      <label className="mb-1 flex items-center gap-1.5 rounded-md border border-overlay-line bg-base px-2">
        <Search className="size-3.5 shrink-0 text-slate-500" />
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={keys}
          placeholder={t("Search projects…")}
          spellCheck={false}
          className="h-7 min-w-0 flex-1 bg-transparent text-slate-100 outline-none placeholder:text-slate-600"
        />
      </label>
      {/* Room for the scrollbar beside the pins, so none hides under it */}
      <ul role="listbox" className="min-h-0 flex-1 overflow-y-auto pr-1 [scrollbar-gutter:stable]">
        {sections.map((x, i) => (
          <Fragment key={x.group ?? ""}>
            {x.group !== null && <li className={`${HEADING} ${i > 0 ? "pt-2" : ""}`}>{x.group}</li>}
            {x.items.map(row)}
          </Fragment>
        ))}
        {order.length === 0 && <li className="px-1.5 py-2 text-[12px] text-slate-500">{t("No project matches")}</li>}
      </ul>
      <button
        type="button"
        onClick={() => (onClose(), onManage())}
        className="mt-1 flex h-8 items-center gap-2 rounded-md border-t border-overlay-line px-1.5 text-left text-slate-300 hover:bg-overlay-hover"
      >
        <ListTree className="size-4 text-slate-500" />
        {t("Manage projects…")}
      </button>
    </div>
  );
}
