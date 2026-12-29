import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, Check as CheckMark, ChevronDown, Copy, FolderGit2, FolderPlus, Info, LayoutList, Radio, RefreshCw, TriangleAlert, X } from "lucide-react";
import { checkup, closeWindow, openUrl, setHarnessConnection, welcomeAtStart, welcomeDone, welcomeFit, type Check } from "../backend";
import { useConnections } from "../assistant";
import { useAccounts } from "../accounts";
import { usePlatform } from "../platform";
import { t } from "../i18n";
import { Tooltip } from "./Tooltip";
import { HOME_URL } from "../links";
import { Wordmark } from "./Dialogs";

/** What each urgency means: shown as the badge's tooltip and in the legend. */
const URGENCY: Record<Check["urgency"], { label: () => string; means: () => string; className: string }> = {
  essential: { label: () => t("essential"), means: () => t("CodeDeck needs it to do its job."), className: "bg-brand/15 text-brand-soft" },
  helpful: { label: () => t("helpful"), means: () => t("Without it, part of CodeDeck is missing."), className: "bg-overlay-hover text-slate-200" },
  niceToHave: { label: () => t("nice to have"), means: () => t("It makes working with CodeDeck nicer."), className: "bg-panel text-slate-400" },
};

/**
 * What is missing, by name. Coding tools are one need: they are missing only when none is there,
 * and then named together ("an AI coding tool: A, B or C").
 */
export function missingNames(checks: Check[]): string[] {
  const missing = checks.filter((c) => c.urgency === "essential" && c.status !== "found");
  const tools = missing.filter((c) => c.kind === "tool").map(nameOf);
  const rest = missing.filter((c) => c.kind !== "tool").map(nameOf);
  return tools.length ? [t("an AI coding tool ({names})", { names: tools.length > 1 ? `${tools.slice(0, -1).join(", ")}${t(" or ")}${tools[tools.length - 1]}` : tools[0] }), ...rest] : rest;
}

/** The name shown: programs by their own name, the rest in the language of the interface. */
function nameOf(c: Check): string {
  if (c.kind === "terminal") return t("Terminal program");
  if (c.kind === "windows") return t("Window system");
  if (c.kind === "tray") return t("Tray");
  return c.name;
}

/** A text in paragraphs: what the program is, then (after a blank line) what it does in CodeDeck. */
function Paragraphs({ text }: { text: string }) {
  return (
    <>
      {text.split("\n\n").map((p, i) => (
        <span key={i} className={i ? "mt-1.5" : undefined}>
          {p}
        </span>
      ))}
    </>
  );
}

/** What it does for CodeDeck, in a sentence or two; a second paragraph for what it does there. */
function purposeOf(c: Check): string {
  switch (c.kind) {
    case "tool":
      return t("The coding agent: the program your AI sessions run in. CodeDeck shows you what the sessions do, what waits for you and what they changed. CodeDeck needs at least one coding agent.");
    case "git":
      return t("CodeDeck reads the changes, the commits and the snapshots from git. With git, CodeDeck can also take you back to an earlier state.");
    case "tmux":
      return t("CodeDeck starts, continues and stops AI sessions in tmux. Without it, CodeDeck only watches sessions you start yourself.");
    case "terminal":
      return t("With the button “Terminal”, CodeDeck opens an AI session in a terminal window with one click.");
    case "windows":
      return t("Under X11 CodeDeck places its windows, holds the global shortcut Ctrl+Alt+L and brings the window of an AI session started by hand to the front. Wayland does not allow that.");
    case "tray":
      return t("The CodeDeck icon in the panel: a click brings CodeDeck to the front, and at login CodeDeck waits there without a window. On GNOME it needs the AppIndicator extension.");
    case "clipboard":
      return t("Lets you paste a screenshot or files copied in the file manager into the prompt of a session in the deck. Without it, pictures go along only as a file or by dragging them in.");
    case "viewer":
      return (
        {
          marq: t("A viewer for Markdown: documents as a formatted page.\n\nIn CodeDeck, “Read in Marq” opens a document or an AI session's closing words there, with an optimized view and extra functions, such as commenting on blocks."),
          dirq: t("A viewer for diffs: old and new side by side, easy to read.\n\nIn the “Changes” tab, a double click on a file opens its diff in Dirq, with an optimized view and extra functions, such as commenting on lines. Without Dirq, CodeDeck shows the diffs itself."),
          hyqe: t("A viewer for HTML pages: rendered, without a browser.\n\nCodeDeck shows the pages an AI session wrote in it."),
          jayq: t("A viewer for JSON: pretty-printed and foldable, with a jq filter.\n\nCodeDeck shows JSON files in it."),
          xaq: t("A viewer for XML: pretty-printed and foldable.\n\nCodeDeck shows XML files in it."),
          cusq: t("A viewer for CSV and TSV: a table to sort and filter.\n\nCodeDeck shows such files in it, e.g. test data in the scratch folder."),
          maiqe: t("A viewer for Mermaid diagrams: one card each, to zoom and export.\n\nCodeDeck shows the diagrams an AI session drew in it."),
          trisq: t("Runs a React component (TSX/JSX) as a mock-up, without a project.\n\nCodeDeck shows the components an AI session wrote in it."),
          shoqe: t("Shows a presentation written in Markdown (*.shoqe.md) as slides, to present.\n\nCodeDeck opens the presentations an AI session wrote in it; you can comment on the slides there for the AI."),
        }[c.id] ?? ""
      );
  }
}

/** The welcome in its own window (`welcome.rs`): CodeDeck greets, says what it looked for on this
 *  computer, how much each matters and what it does for CodeDeck. */
export default function Welcome() {
  const [checks, setChecks] = useState<Check[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [off, setOff] = useState(false);
  // "Tell me more" turns to the second page: the project list explained
  const [page, setPage] = useState<"checks" | "projects">("checks");
  // The page on the project list is 800 px wide and as high as its text; back on the first page the
  // window has its first size again (user, 2026-11-21). The width first: the text's height follows it
  useEffect(() => {
    // The first page's size, as in welcome.rs (`FIRST`)
    if (page === "checks") return void (window.innerWidth !== 660 && welcomeFit(660, 800));
    const measure = () => {
      const content = document.querySelector<HTMLElement>("[data-page=projects]");
      const footer = document.querySelector<HTMLElement>("[data-page-footer]");
      const last = content?.lastElementChild;
      if (!content || !footer || !last) return;
      // To the end of its last part, not scrollHeight: in a window higher than the text that is the window's height
      const text = last.getBoundingClientRect().bottom - content.getBoundingClientRect().top + content.scrollTop + parseFloat(getComputedStyle(content).paddingBottom);
      void welcomeFit(800, text + footer.offsetHeight);
    };
    if (window.innerWidth === 800) return measure();
    void welcomeFit(800, window.innerHeight);
    const timer = setTimeout(measure, 250);
    return () => clearTimeout(timer);
  }, [page]);
  const machine = usePlatform();
  // Escape closes the window, as every dialog of CodeDeck (user, 2026-12-09); the choice in the footer is
  // stored at once, so nothing is lost
  useEffect(() => {
    const escape = (e: KeyboardEvent) => e.key === "Escape" && !e.defaultPrevented && void closeWindow();
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, []);
  useEffect(() => {
    document.title = t("Welcome to CodeDeck");
    void checkup(false).then(setChecks);
    void welcomeAtStart().then((on) => setOff(!on));
  }, []);
  const again = () => {
    setChecking(true);
    void checkup(true)
      .then(setChecks)
      .finally(() => setChecking(false));
  };
  // Stored at once: closing the window by its frame keeps the choice too
  const turnOff = (v: boolean) => {
    setOff(v);
    void welcomeDone(v);
  };
  const missing = checks?.filter((c) => c.urgency === "essential" && c.status !== "found") ?? [];
  return (
    <div className="flex h-screen flex-col bg-base text-[13px] text-slate-300">
      {page === "projects" ? (
        <ProjectsExplained />
      ) : (
      // The page itself never scrolls (user, 2026-12-09): everything keeps its height, only the list of what was
      // found gives way and scrolls inside its box
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden px-7 pt-7 pb-4 [&>*]:shrink-0">
        <header className="flex flex-col items-center gap-1.5 text-center">
          <img src="/codedeck.svg" alt="" className="mb-1 size-16" />
          <Wordmark className="text-[34px] leading-none" />
          <h1 className="mt-1 text-[15px] font-semibold text-slate-100">{t("Welcome to CodeDeck")}</h1>
          <p className="text-slate-400">{t("CodeDeck looked for what it works with on this computer.")}</p>
        </header>
        {checks && (
          <p className={missing.length ? "text-problem" : "text-added"}>
            {missing.length ? t("CodeDeck needs something that is missing: {names}.", { names: missingNames(checks).join(", ") }) : t("Everything CodeDeck needs is there.")}
          </p>
        )}
        <section className="flex min-h-[132px] flex-col rounded-md bg-panel [flex-shrink:1]!">
          <div className="flex items-center border-b border-line px-3 py-1.5 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
            {t("Found on this computer")}
            <button
              type="button"
              disabled={checking}
              onClick={again}
              className="ml-auto flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-normal tracking-normal text-slate-400 normal-case hover:bg-overlay-hover hover:text-slate-100 disabled:opacity-50"
            >
              <RefreshCw className={`size-3 ${checking ? "animate-spin" : ""}`} />
              {t("Check again")}
            </button>
          </div>
          <ScrollingList>{checks ? checks.map((c) => <Row key={c.id} check={c} />) : <p className="px-3 py-2 text-slate-500">{t("Looking…")}</p>}</ScrollingList>
        </section>
        <Legend />
        {machine.wayland && <WaylandWarning command={machine.toggleCommand} />}
      </div>
      )}
      <footer data-page-footer className="flex items-center gap-3 border-t border-line px-5 py-3">
        <label className="flex cursor-pointer items-center gap-2 text-[12px] text-slate-300">
          <input type="checkbox" checked={off} onChange={(e) => turnOff(e.target.checked)} />
          {t("Don't show this at start")}
        </label>
        {page === "checks" ? (
          <>
            <button type="button" onClick={() => setPage("projects")} className="ml-auto rounded-md px-3 py-1 text-slate-200 hover:bg-overlay-hover">
              {t("Tell me more")}
            </button>
            <button type="button" onClick={() => void closeWindow()} className="rounded-md bg-brand-fill px-3 py-1 font-medium text-on-accent hover:bg-brand-fill-hover">
              {t("I know my way around")}
            </button>
          </>
        ) : (
          <>
            <button type="button" onClick={() => setPage("checks")} className="ml-auto flex items-center gap-1 rounded-md px-3 py-1 text-slate-200 hover:bg-overlay-hover">
              <ArrowLeft className="size-3.5" />
              {t("Back")}
            </button>
            <button type="button" onClick={() => void closeWindow()} className="rounded-md bg-brand-fill px-3 py-1 font-medium text-on-accent hover:bg-brand-fill-hover">
              {t("Let's go")}
            </button>
          </>
        )}
      </footer>
    </div>
  );
}

/** The second page: the project list, empty at the first start, explained in four cards: what it
 *  shows, what a project is, what "hearing its sessions" means, how projects get on it and open. */
function ProjectsExplained() {
  const cards: { icon: ReactNode; title: string; lead: string; points: ReactNode[] }[] = [
    {
      icon: <LayoutList className="size-5" />,
      title: t("The control room"),
      lead: t("All your projects and their AI sessions are in the control room: it is the start page, and in every project window the tile on top of the project bar opens it (Ctrl+L). At the first start it is empty. Later it shows:"),
      points: [
        <>{t("your projects,")} <b>{t("grouped by the folders they are in")}</b></>,
        <><b>{t("Needs you")}</b>: {t("the AI sessions of all projects that ask you something or have finished their turn")}</>,
        <><b>{t("Pinned")}</b>: {t("the projects that also stand in the narrow project bar on the left of every project window")}</>,
      ],
    },
    {
      icon: <FolderGit2 className="size-5" />,
      title: t("A project"),
      lead: t("A project is a folder you work on with AI. Usually it is a git repository, or a folder with several repositories."),
      points: [t("CodeDeck shows you the project's AI sessions, what they changed and the project's git history."), t("When an AI session makes changes in the project, CodeDeck takes snapshots you can always go back to."), t("You keep working with your AI sessions where you are used to: in the terminal or in the desktop app.")],
    },
    {
      icon: <Radio className="size-5" />,
      title: t("Hearing AI sessions"),
      lead: t("Your coding agent tells CodeDeck every step of an AI session: when it starts, when it works, when it asks you something and when it has finished its turn."),
      points: [
        t("This works for every project on the list, even while its window is closed."),
        t("The list then marks the project with “asks” or “done”, and the desktop can notify you."),
        t("For that you connect the coding agent with CodeDeck once: on the first page of this window, or later under Settings → Coding agents."),
      ],
    },
    {
      icon: <FolderPlus className="size-5" />,
      title: t("Adding and opening"),
      lead: t("You add new projects with + at the top of the control room:"),
      points: [
        <><b>{t("Add a project…")}</b>: {t("adds one folder")}</>,
        <><b>{t("All projects in a folder…")}</b>: {t("adds every folder in it, e.g. all folders in ~/projects")}</>,
        t("A click on a project opens it."),
      ],
    },
  ];
  return (
    <div data-page="projects" className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6 pt-6 pb-4">
      <header className="flex items-center gap-3">
        <img src="/codedeck.svg" alt="" className="size-10" />
        <div className="flex flex-col">
          <h1 className="text-[17px] font-semibold text-slate-100">{t("Your projects")}</h1>
          <p className="text-slate-400">{t("How you work with your projects.")}</p>
        </div>
      </header>
      <div className="grid grid-cols-2 gap-3">
        {cards.map((card) => (
          <section key={card.title} className="flex flex-col gap-2 rounded-lg border border-line bg-panel p-3.5">
            <h2 className="flex items-center gap-2.5 font-semibold text-slate-100">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-brand/15 text-brand-soft">{card.icon}</span>
              {card.title}
            </h2>
            <p className="text-[12px] text-slate-300">{card.lead}</p>
            <ul className="flex flex-col gap-1 text-[12px] text-slate-400 [&_b]:font-medium [&_b]:text-slate-200">
              {card.points.map((point, i) => (
                <li key={i} className="flex gap-1.5">
                  <span className="mt-[7px] size-1 shrink-0 rounded-full bg-slate-500" />
                  <span>{point}</span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <button type="button" onClick={() => void openUrl(HOME_URL)} className="action-text self-start text-[12px] text-brand-soft">
        {t("More on the website")}
      </button>
    </div>
  );
}

/** One thing looked for: name (linked to its page), status, urgency, what it does as a tooltip. */
/**
 * The list of what was found, scrolling inside its box when the window is too low. That it scrolls must be
 * seen (user, 2026-12-09): a scrollbar that is always there, a shade at the edge where more is, and below
 * a line that says how many rows are still hidden; a click on it scrolls on.
 */
function ScrollingList({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ above: false, below: 0 });
  const measure = () => {
    const el = box.current;
    if (!el) return;
    const bottom = el.scrollTop + el.clientHeight;
    const hidden = [...el.children].filter((row) => (row as HTMLElement).offsetTop + (row as HTMLElement).offsetHeight / 2 > bottom).length;
    const next = { above: el.scrollTop > 2, below: el.scrollHeight - bottom > 2 ? Math.max(hidden, 1) : 0 };
    // Only a change sets it: measured after every render, an equal new object would render again for ever
    setEdges((now) => (now.above === next.above && now.below === next.below ? now : next));
  };
  useLayoutEffect(() => {
    measure();
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  });
  return (
    <div className="relative flex min-h-0 flex-col">
      <div
        ref={box}
        onScroll={measure}
        className="relative flex min-h-0 flex-col overflow-y-scroll py-1 [scrollbar-color:var(--color-slate-500)_transparent] [scrollbar-width:thin]"
      >
        {children}
      </div>
      {edges.above && <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-6 bg-gradient-to-b from-panel to-transparent" />}
      {edges.below > 0 && (
        <button
          type="button"
          onClick={() => box.current?.scrollBy({ top: box.current.clientHeight * 0.8, behavior: "smooth" })}
          className="absolute inset-x-0 bottom-0 flex h-10 items-end justify-center bg-gradient-to-t from-panel via-panel/90 to-transparent pb-1"
        >
          <span className="action-text flex items-center gap-1 rounded-full border border-line bg-raised px-2.5 py-0.5 text-[11px] text-slate-200">
            <ChevronDown className="size-3.5" />
            {t("{n} more below", { n: edges.below })}
          </span>
        </button>
      )}
    </div>
  );
}

function Row({ check: c }: { check: Check }) {
  // Another coding tool besides the one there: an offer, not a lack
  const offer = c.kind === "tool" && c.status !== "found" && c.urgency !== "essential";
  const urgency = offer ? { label: () => t("also supported"), means: () => t("CodeDeck works with it as well. You do not need it: one AI coding tool is enough."), className: URGENCY.niceToHave.className } : URGENCY[c.urgency];
  const status = offer ? (
    <span className="text-slate-500">{t("not installed")}</span>
  ) : c.status === "found" ? (
      <span className="flex items-center gap-1 text-added">
        <CheckMark className="size-3.5" />
        {t("found")}
      </span>
    ) : c.status === "limited" ? (
      <span className="flex items-center gap-1 text-changed">
        <TriangleAlert className="size-3.5" />
        {t("limited")}
      </span>
    ) : (
      <span className={`flex items-center gap-1 ${c.urgency === "essential" ? "text-problem" : "text-slate-500"}`}>
        <X className="size-3.5" />
        {t("missing")}
      </span>
    );
  return (
    <div className="flex flex-col px-3 py-1">
      <div className="flex items-center gap-3">
        <span className="w-40 shrink-0 truncate">
          {c.url ? (
            <button type="button" onClick={() => void openUrl(c.url!)} className="action-text text-slate-100" title={c.url}>
              {nameOf(c)}
            </button>
          ) : (
            <span className="text-slate-100">{nameOf(c)}</span>
          )}
        </span>
        <span className="flex w-44 shrink-0 items-center gap-2 text-[12px]">
          {status}
          {c.detail && <span className="truncate text-slate-500">{c.detail}</span>}
        </span>
        <span className={`rounded px-1.5 py-0.5 text-[11px] whitespace-nowrap ${urgency.className}`} title={urgency.means()}>
          {urgency.label()}
        </span>
        <Tooltip content={<Paragraphs text={purposeOf(c)} />} className="ml-auto flex" delay={0}>
          <Info className="size-4 text-slate-500 hover:text-slate-200" aria-label={t("What it does for CodeDeck")} />
        </Tooltip>
      </div>
      {c.status === "missing" && c.install && <CopyLine text={c.install} />}
      {c.kind === "tool" && c.status === "found" && <Connect harness={c.id.replace(/^tool:/, "")} />}
    </div>
  );
}

/**
 * Whether the coding agent reports to CodeDeck, with Connect beside each configuration that does not
 * yet. It is the step a first start needs most, so it is here, where one looks at the start, and not
 * only in the settings (user, 2026-11-21).
 */
function Connect({ harness }: { harness: string }) {
  const hooks = useConnections();
  const accounts = useAccounts().filter((a) => a.harness === harness && a.kind !== "backup");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!hooks.setups) return null;
  const of = (dir: string) => hooks.setups?.find((c) => c.harness === harness && c.dir === dir);
  const open = accounts.filter((a) => {
    const c = of(a.dir);
    return c && (!c.installed || c.other);
  });
  const connect = async (dir: string) => {
    setBusy(dir);
    setError(null);
    try {
      hooks.update(await setHarnessConnection(harness, dir, true));
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(null);
    }
  };
  if (!accounts.length) return null;
  if (!open.length) {
    return (
      <span className="ml-43 flex items-center gap-1 py-0.5 text-[12px] text-added">
        <CheckMark className="size-3.5" />
        {t("Connected with CodeDeck")}
      </span>
    );
  }
  return (
    <div className="ml-43 flex flex-col gap-1 py-1 text-[12px]">
      <span className="text-problem">{t("Not connected yet: CodeDeck does not hear its AI sessions.")}</span>
      {open.map((a) => (
        <span key={a.dir} className="flex items-center gap-2">
          <span className="truncate text-slate-200">{a.name}</span>
          <span className="truncate font-mono text-[11px] text-slate-500">{a.dir.replace(/^\/home\/[^/]+/, "~")}</span>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void connect(a.dir)}
            className="ml-auto shrink-0 rounded-md bg-brand-fill px-2 py-0.5 font-medium text-on-accent hover:bg-brand-fill-hover disabled:opacity-60"
          >
            {of(a.dir)?.other ? t("Switch to this CodeDeck") : t("Connect")}
          </button>
        </span>
      ))}
      {error && <span className="text-problem">{error}</span>}
    </div>
  );
}

/** What the three urgencies mean. */
function Legend() {
  return (
    <div className="flex flex-col gap-1 text-[12px] text-slate-400">
      {(Object.keys(URGENCY) as Check["urgency"][]).map((k) => (
        <span key={k} className="flex items-center gap-2">
          <span className={`w-24 shrink-0 rounded px-1.5 py-0.5 text-center text-[11px] ${URGENCY[k].className}`}>{URGENCY[k].label()}</span>
          {URGENCY[k].means()}
        </span>
      ))}
    </div>
  );
}

/** A command to copy: what installs a missing program, what to bind to a key. */
function CopyLine({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className="mt-1 flex items-center gap-1.5">
      <code className="selectable min-w-0 truncate rounded bg-base/70 px-1.5 py-0.5 font-mono text-[11px] text-slate-200">{text}</code>
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard.writeText(text);
          setCopied(true);
        }}
        className="flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-slate-400 hover:bg-overlay-hover hover:text-slate-100"
      >
        <Copy className="size-3" />
        {copied ? t("Copied") : t("Copy")}
      </button>
    </span>
  );
}

/** Under Wayland: what works differently, and the command a desktop binds to a key instead of the
 *  global shortcut (docs/SITZUNGEN-PRUEFUNG.md, decision 4). */
function WaylandWarning({ command }: { command: string }) {
  const items: [string, ReactNode][] = [
    [t("Global shortcuts (Ctrl+Alt+L)"), <>{t("Bind this command to a key in your desktop's keyboard settings; it brings CodeDeck to the front or away:")}<CopyLine text={command} /></>],
    [t("If you started an AI session by hand in a terminal, “Terminal” cannot bring that window to the front"), t("Switch to it yourself. AI sessions started in CodeDeck run in tmux and open in a new terminal as usual.")],
    [t("Placing windows: the start page at the screen's edge, project windows beside it"), t("The desktop places the windows; CodeDeck keeps their size.")],
    [t("Coming to the front on a click in a notification or the tray"), t("The desktop may only say that CodeDeck wants attention: click it in the taskbar.")],
    [t("Marks on the taskbar icon (asks, done)"), t("The window title and the taskbar's attention signal tell what waits.")],
  ];
  return (
    <section className="flex flex-col gap-2 rounded-md border border-changed/40 bg-area-wait px-3 py-2.5">
      <h2 className="flex items-center gap-2 font-semibold text-changed">
        <TriangleAlert className="size-4" />
        {t("Wayland limits some functions")}
      </h2>
      <p className="text-[12px]">{t("Under Wayland, programs may not reach into the windows of other programs. That protects you, but it is why a few things in CodeDeck work differently here. Everything else works as usual.")}</p>
      <dl className="flex flex-col gap-2">
        {items.map(([lost, instead]) => (
          <div key={lost} className="flex flex-col gap-0.5">
            <dt className="text-slate-100">{lost}</dt>
            <dd className="flex flex-col text-[12px] text-slate-400">{instead}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
