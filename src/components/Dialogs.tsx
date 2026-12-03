import { StartRules } from "./StartRules";
import { Fragment, useEffect, useState, type ReactNode } from "react";
import { Copy, X } from "lucide-react";
import { openWelcome, closeWindow, panelView, harnessList, onSettingsSection, type HarnessInfo, appInfo, autostartState, setAutostart, type AutostartState, machineSettings, setMachineSetting, onSettingsChanged, createDesktopProfile, desktopProfiles, setHarnessConnection, harnessConnections, reviewHooks, live, type Connection, globalShortcuts, onShortcutsChanged, openUrl, setAccount, trashAccount, type Account, type AppInfo, type AssistantState, type GlobalShortcut } from "../backend";
import { useAccounts } from "../accounts";
import { useFileSettings } from "../fileView";
import { GUIDE_DEFAULTS, GUIDE_ROLES } from "../guides";
import { useExpiry, type ScratchKind } from "../scratch";
import type { GuideRole } from "../backend";
import { usePlatform } from "../platform";
import { PlatformFacts, platformFacts } from "./PlatformFacts";
import { AccountMark, MarkPicker } from "./ProjectMark";
import { useConnections } from "../assistant";
import { closeDialog, useDialog, type SettingsSection } from "../dialogs";
import { lang, setLang, t, T } from "../i18n";
import { EventsChoice, ThemeChoice } from "./ThemeChoice";
import { useWindowHelp, WindowHelp } from "./WindowHelp";
import { AttentionChoice, QuietChoice } from "./AttentionChoice";

/** The page of the app; bespex.run/codedeck once the website has moved to bespex.run. */
export const HOME_URL = "https://bespex.github.io/codedeck/";
export const SOURCE_URL = "https://github.com/bespex/CodeDeck";
/** The manual on the website, in the language of the interface. */
export const manualUrl = () => `https://bespex.run/codedeck/manual/${lang}/`;

/** The open dialog, over the whole window. */
export function Dialogs({ assistant }: { assistant: AssistantState }) {
  const dialog = useDialog();
  useWindowHelp();
  if (!dialog) return null;
  if (dialog.kind === "about") return <About />;
  if (dialog.kind === "windowHelp") return <WindowHelp assistant={assistant} />;
  return <Shortcuts />;
}

/** Closes the dialog, or its window where it is a window of its own (About, shortcuts from the start page). */
export const closeHere = () => (panelView ? void closeWindow() : closeDialog());

/** A dialog over a dimmed window; Escape or a click beside it closes it. As a window of its own it
 *  fills the window instead. */
export function Modal(props: { title: string; width: string; children: ReactNode; bare?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && closeHere();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  if (panelView) {
    return (
      <div role="dialog" aria-label={props.title} className="flex h-screen flex-col overflow-y-auto bg-panel text-[13px] text-slate-300">
        {props.children}
      </div>
    );
  }
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3 sm:p-6" onMouseDown={(e) => e.target === e.currentTarget && closeDialog()}>
      <div role="dialog" aria-modal="true" aria-label={props.title} className={`surface-overlay flex max-h-full max-w-full flex-col overflow-hidden rounded-xl text-[13px] text-slate-300 ${props.width}`}>
        {!props.bare && (
          <header className="flex shrink-0 items-center border-b border-overlay-line px-4 py-3">
            <h2 className="text-[14px] font-semibold text-slate-100">{props.title}</h2>
            <button type="button" aria-label={t("Close")} onClick={closeDialog} className="ml-auto rounded p-1 text-slate-400 hover:bg-overlay-hover hover:text-slate-100">
              <X className="size-4" />
            </button>
          </header>
        )}
        {props.children}
      </div>
    </div>
  );
}

/** The wordmark: the name in small letters, which is also the command (D26); "code" in the
 *  brand orange: what the deck is about. */
export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`font-extrabold tracking-[-0.03em] text-slate-100 ${className}`}>
      <span className="text-brand">code</span>deck
    </span>
  );
}

/** What CodeDeck is, which version, where to find more; the version copied for a bug report. */
export function About() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [copied, setCopied] = useState(false);
  const machine = usePlatform();
  useEffect(() => {
    appInfo().then(setInfo);
  }, []);
  const version = info ? `${info.version}${info.commit ? ` (${info.commit})` : ""}` : "…";
  const link = (label: string, url: string) => (
    <button type="button" onClick={() => openUrl(url)} className="action-text text-[12px] text-brand-soft">
      {label}
    </button>
  );
  return (
    <Modal title={t("About CodeDeck")} width="w-[420px]" bare>
      <div className="relative flex flex-col items-center gap-1.5 px-6 pt-7 pb-4 text-center">
        <button type="button" aria-label={t("Close")} onClick={closeHere} className="absolute top-3 right-3 rounded p-1 text-slate-400 hover:bg-overlay-hover hover:text-slate-100">
          <X className="size-4" />
        </button>
        <img src="/codedeck.svg" alt="" className="mb-1 size-16" />
        {/* The wordmark, what CodeDeck is, and the play on "co" as its motto (D26) */}
        <Wordmark className="text-[34px] leading-none" />
        <p className="text-slate-400">
          <span className="font-medium text-slate-200">CodeDeck</span> – {t("AI session radar for Linux")}
        </p>
        <p className="text-[12px] text-slate-500 italic">{t("Your co-deck for AI sessions")}</p>
        <p className="text-[12px] text-slate-500">{t("Version {version}", { version })}</p>
        {/* What CodeDeck found here: what a missing button is missing (docs/SITZUNGEN-PRUEFUNG.md S3) */}
        <div className="mt-2 w-full rounded-md bg-panel px-3 py-2 text-left">
          <div className="mb-1 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">{t("Detected on this computer")}</div>
          <PlatformFacts platform={machine} />
        </div>
        <div className="mt-1 flex gap-3">
          {link(t("Website"), HOME_URL)}
          {link(t("Source code"), SOURCE_URL)}
          {link(t("License: MIT"), `${SOURCE_URL}/blob/main/LICENSE`)}
        </div>
      </div>
      <footer className="flex items-center border-t border-overlay-line px-4 py-2.5">
        <button
          type="button"
          disabled={!info}
          onClick={() => {
            void navigator.clipboard.writeText(`CodeDeck ${version} · ${info?.os} · ${platformFacts(machine).map((f) => `${f.label}: ${f.value}`).join(" · ")} · ${navigator.userAgent}`);
            setCopied(true);
          }}
          className="flex items-center gap-1.5 rounded px-1.5 py-0.5 text-[12px] text-slate-400 hover:bg-overlay-hover hover:text-slate-100"
        >
          <Copy className="size-3.5" />
          {copied ? t("Copied") : t("Copy version")}
        </button>
        <span className="ml-auto font-extrabold tracking-[-0.03em] text-slate-100">
          <span className="text-brand">be</span> spex
        </span>
      </footer>
    </Modal>
  );
}

/** The global shortcuts and who holds them; read again when that changes. */
function useGlobalShortcuts(): GlobalShortcut[] {
  const [keys, setKeys] = useState<GlobalShortcut[]>([]);
  useEffect(() => {
    const load = () => void globalShortcuts().then(setKeys);
    load();
    return onShortcutsChanged(load);
  }, []);
  return keys;
}

/** What the global shortcut does (there is one, Ctrl+Alt+L). */
const shortcutAction = () => t("CodeDeck to the front from anywhere, or away when it is in front; without a project window the start page");

/** Says when a global shortcut does not work; CodeDeck holds it for all its windows. */
function ShortcutState({ shortcut }: { shortcut: GlobalShortcut }) {
  if (shortcut.state === "taken") return <span className="text-changed">{t("Taken by another program: it does nothing.")}</span>;
  if (shortcut.state === "unsupported") return <UnsupportedShortcut />;
  return null;
}

/** Under Wayland: the way that works instead, a key bound in the desktop to `codedeck --toggle`. */
function UnsupportedShortcut() {
  const command = usePlatform().toggleCommand;
  return (
    <span className="text-slate-500">
      {t("This desktop has no global shortcuts (Wayland). Instead, bind this to a key in its keyboard settings:")}{" "}
      <code className="selectable rounded bg-base/70 px-1 font-mono text-[11px] text-slate-300">{command}</code>
    </span>
  );
}

/** The keyboard shortcuts and mouse gestures CodeDeck knows. */
export function Shortcuts() {
  const global = useGlobalShortcuts();
  const rows: [string, ReactNode][] = [
    ...global.map((s): [string, ReactNode] => [
      s.keys.replace("Ctrl", t("Ctrl")),
      <>
        {shortcutAction()} <span className="text-slate-500">· {t("also when CodeDeck has no focus")}</span>
        <div className="text-[12px]">
          <ShortcutState shortcut={s} />
        </div>
      </>,
    ]),
    [`${t("Ctrl")}+B`, t("Fold or show the file list")],
    [`${t("Ctrl")}+W`, t("Close project (its window; the last one leaves the start page)")],
    [`${t("Ctrl")}+Tab`, t("Back to the project shown before")],
    [`${t("Ctrl")}+G`, t("Git actions of the project's repository: commit, pull, push, fetch")],
    [t("Ctrl+Shift+G"), t("Git commands CodeDeck ran")],
    [t("Ctrl+Shift+L"), t("Fold or show the project list")],
    [t("Ctrl+click"), t("On a project or folder: open it in a new window. On the trail: compare with the point shown")],
    [t("Middle click"), t("On a file: edit it. On a project: open it in a new window")],
    [t("Ctrl+Enter"), t("Commit, or save a line comment")],
    ["Esc", t("Close a menu or dialog")],
    [t("Shift+right click"), t("The web view's own menu (developer tools)")],
  ];
  return (
    <Modal title={t("Keyboard shortcuts")} width="w-[560px]">
      <table className="m-4 text-[13px]">
        <tbody>
          {rows.map(([key, what]) => (
            <tr key={key} className="border-b border-overlay-line/60 last:border-0">
              <td className="py-1.5 pr-4 align-top whitespace-nowrap">
                <kbd className="rounded border border-overlay-line bg-base px-1.5 py-0.5 font-mono text-[11px] text-slate-200">{key}</kbd>
              </td>
              <td className="py-1.5 text-slate-300">{what}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Modal>
  );
}

const SECTIONS: [SettingsSection, string][] = [
  ["general", "General"],
  ["interface", "Interface"],
  ["theme", "Theme"],
  ["notifications", "Notifications"],
  ["files", "Files and folders"],
  ["tools", "Coding agents"],
];

/**
 * All settings, by area, in a window of their own (`?view=settings`, src-tauri/src/settings.rs):
 * every setting applies to this computer, so they open with or without a project. Each says what it
 * applies to; a change takes effect at once, there is nothing to save. Areas come as their values
 * become settable (docs/KOPFLEISTE.md).
 */
export function SettingsWindow() {
  const [section, setSection] = useState<SettingsSection>(() => {
    const asked = new URLSearchParams(window.location.search).get("section");
    return SECTIONS.some(([id]) => id === asked) ? (asked as SettingsSection) : "general";
  });
  const [harnesses, setHarnesses] = useState<HarnessInfo[]>([]);
  useEffect(() => void harnessList().then(setHarnesses).catch(() => {}), []);
  // Within "Coding agents": one tool's page, or the overview of all (`?tool=<id>` opens one)
  const [tool, setTool] = useState<string | null>(() => new URLSearchParams(window.location.search).get("tool"));
  const shownTool = harnesses.find((h) => h.id === tool);
  useEffect(() => onSettingsSection((asked) => SECTIONS.some(([id]) => id === asked) && setSection(asked as SettingsSection)), []);
  return (
    <div className="flex h-screen flex-col bg-panel text-[13px] text-slate-300">
      {/* Narrow, the areas come as a row above the settings */}
      <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
        <nav className="flex shrink-0 gap-1 overflow-x-auto border-b border-overlay-line p-2 sm:block sm:w-52 sm:border-r sm:border-b-0">
          {SECTIONS.map(([id, label]) => (
            <Fragment key={id}>
              <button
                type="button"
                onClick={() => {
                  setSection(id);
                  setTool(null);
                }}
                className={`block shrink-0 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap sm:w-full ${section === id && !tool ? "bg-overlay-hover text-slate-50" : "text-slate-300 hover:bg-overlay-hover/60"}`}
              >
                {t(label)}
              </button>
              {/* Each coding agent its own page, below its heading */}
              {id === "tools" &&
                harnesses.map((h) => (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => {
                      setSection("tools");
                      setTool(h.id);
                    }}
                    className={`block shrink-0 rounded-md py-1 pr-2.5 pl-2.5 text-left text-[12px] whitespace-nowrap sm:w-full sm:pl-6 ${section === "tools" && tool === h.id ? "bg-overlay-hover text-slate-50" : "text-slate-400 hover:bg-overlay-hover/60"}`}
                  >
                    {h.name}
                  </button>
                ))}
            </Fragment>
          ))}
        </nav>
        <div className="min-h-0 min-w-0 flex-1 overflow-y-auto px-4 py-3 sm:px-5">
          {section === "general" && <General />}
          {section === "interface" && <Interface />}
          {section === "theme" && <ThemeSettings />}
          {section === "notifications" && <Notifications />}
          {section === "files" && <FilesAndFolders />}
          {section === "tools" && !shownTool && <Tools harnesses={harnesses} open={setTool} />}
          {section === "tools" && shownTool && <ToolPage harness={shownTool} />}
        </div>
      </div>
    </div>
  );
}

/** One setting: what it is, a sentence why, the control, and what it applies to. */
function Setting(props: { label: string; note?: string; scope: "machine" | "project"; children: ReactNode }) {
  return (
    // Narrow (the sidebar): one below the other
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 border-b border-overlay-line/60 py-2.5 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
      <div>
        <div className="text-slate-100">{props.label}</div>
        {props.note && <div className="text-[12px] text-slate-500">{props.note}</div>}
      </div>
      <div className="col-span-2 row-start-2 sm:col-span-1 sm:row-start-auto">{props.children}</div>
      <span className="col-start-2 row-start-1 self-start rounded-full sm:col-start-auto sm:row-start-auto sm:self-center border border-overlay-line px-2 text-center text-[11px] whitespace-nowrap text-slate-400">
        {props.scope === "machine" ? t("this computer") : t("this project")}
      </span>
    </div>
  );
}

/** CodeDeck at login: not at all, or in the tray without a window (an entry in the desktop's autostart folder). */
function AtLogin() {
  const [state, setState] = useState<AutostartState | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => void autostartState().then(setState).catch((e) => setError(String(e))), []);
  const choose = (on: boolean) => {
    setError(null);
    void setAutostart(on)
      .then(setState)
      .catch((e) => setError(String(e)));
  };
  const on = !!state?.on;
  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex rounded-md border border-overlay-line p-0.5" role="radiogroup" aria-label={t("At login")}>
        {(
          [
            [false, t("Off")],
            [true, t("In the tray")],
          ] as const
        ).map(([v, label]) => (
          <button
            key={String(v)}
            type="button"
            role="radio"
            aria-checked={on === v}
            // A development build cannot be the entry (the backend refuses it too); turning it off still works
            disabled={!state || (v && state.dev)}
            onClick={() => choose(v)}
            className={`rounded px-2 py-0.5 text-[12px] ${on === v ? "bg-overlay-hover text-slate-100" : "text-slate-500 hover:text-slate-200"}`}
          >
            {label}
          </button>
        ))}
      </div>
      {/* An entry with a development build shows empty windows at login: the dev server is not running then */}
      {state?.needs_server && (
        <span className="max-w-64 text-right text-[11px] break-all text-problem">
          {t("Starts the development build {program}. It needs the dev server, so its windows stay empty at login.", { program: state.program ?? "" })}
        </span>
      )}
      {state?.dev && !state.on && <span className="max-w-64 text-right text-[11px] text-slate-500">{t("A development build cannot start at login. Use an installed CodeDeck.")}</span>}
      {/* Another installation in the entry (a build, a package): say which, choosing again takes this one */}
      {state?.on && !state.this && !state.needs_server && !state.dev && state.program && (
        <span className="max-w-64 text-right text-[11px] break-all text-changed">{t("Starts {program}. Choose “In the tray” again for this one.", { program: state.program })}</span>
      )}
      {error && <span className="selectable max-w-64 text-right text-[11px] text-problem">{error}</span>}
    </div>
  );
}

/** Today's list when CodeDeck starts ("at start", docs/SITZUNGEN.md A12): left alone, or its sessions start. */
function TodayAtStart() {
  const [on, setOn] = useState(false);
  useEffect(() => void machineSettings().then((m) => setOn(m.startTodayAtStart === true)), []);
  const choose = (v: boolean) => {
    setOn(v);
    void setMachineSetting("startTodayAtStart", v || null);
  };
  return (
    <div className="flex rounded-md border border-overlay-line p-0.5" role="radiogroup" aria-label={t("Today's list")}>
      {(
        [
          [false, t("Off")],
          [true, t("Start with CodeDeck")],
        ] as const
      ).map(([v, label]) => (
        <button
          key={String(v)}
          type="button"
          role="radio"
          aria-checked={on === v}
          onClick={() => choose(v)}
          className={`rounded px-2 py-0.5 text-[12px] ${on === v ? "bg-overlay-hover text-slate-100" : "text-slate-500 hover:text-slate-200"}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** The screen CodeDeck opens on: the main one, or wherever the window manager puts it. */
function StartScreen() {
  const [value, setValue] = useState<"primary" | "last">("primary");
  useEffect(() => void machineSettings().then((m) => setValue(m.startMonitor === "last" ? "last" : "primary")), []);
  const choose = (v: "primary" | "last") => {
    setValue(v);
    void setMachineSetting("startMonitor", v === "primary" ? null : v);
  };
  return (
    <div className="flex rounded-md border border-overlay-line p-0.5" role="radiogroup" aria-label={t("Starts on")}>
      {(
        [
          ["primary", t("Main screen")],
          ["last", t("Where the system puts it")],
        ] as const
      ).map(([v, label]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          onClick={() => choose(v)}
          className={`rounded px-2 py-0.5 text-[12px] ${value === v ? "bg-overlay-hover text-slate-100" : "text-slate-500 hover:text-slate-200"}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function General() {
  const global = useGlobalShortcuts();
  return (
    <>
      <h3 className="mb-1 font-semibold text-slate-100">{t("General")}</h3>
      <Setting
        label={t("At login")}
        note={t("CodeDeck starts without a window and hears your AI sessions from the start; the tray icon brings it to the front.")}
        scope="machine"
      >
        <AtLogin />
      </Setting>
      <Setting
        label={t("Today's list")}
        note={t("When CodeDeck starts (also at login), every project on today's list without a running AI session starts its session, as ▶ in the project list does. Nothing starts twice.")}
        scope="machine"
      >
        <TodayAtStart />
      </Setting>
      <Setting label={t("Welcome")} note={t("What CodeDeck looked for on this computer and what it does for CodeDeck; shown at every start until you turn it off there.")} scope="machine">
        <button type="button" onClick={() => void openWelcome()} className="action-text text-[12px] text-brand-soft">
          {t("Show")}
        </button>
      </Setting>
      <Setting label={t("Starts on")} note={t("The screen CodeDeck opens on. Windows opened later follow the start page.")} scope="machine">
        <StartScreen />
      </Setting>
      <Setting
        label={t("Global shortcuts")}
        note={t("Work also when CodeDeck has no focus or is hidden. With several windows one of them holds them and acts for all.")}
        scope="machine"
      >
        <div className="flex flex-col gap-1 text-[12px]">
          {global.map((s) => (
            <div key={s.keys} className="flex flex-col">
              <span className="flex items-center gap-2 whitespace-nowrap">
                <kbd className="rounded border border-overlay-line bg-base px-1.5 py-0.5 font-mono text-[11px] text-slate-200">{s.keys.replace("Ctrl", t("Ctrl"))}</kbd>
                <span className="text-slate-300">{t("to the front")}</span>
              </span>
              <ShortcutState shortcut={s} />
            </div>
          ))}
        </div>
      </Setting>
    </>
  );
}

/** How CodeDeck speaks: the language. How it looks has an area of its own (Theme). */
function Interface() {
  return (
    <>
      <h3 className="mb-1 font-semibold text-slate-100">{t("Interface")}</h3>
      <Setting label={t("Language")} note={t("Follows the system until chosen here. What the assistant gets stays in English.")} scope="machine">
        <div className="flex rounded-md border border-overlay-line p-0.5" role="radiogroup" aria-label={t("Language")}>
          {(["en", "de"] as const).map((l) => (
            <button
              key={l}
              type="button"
              role="radio"
              aria-checked={lang === l}
              onClick={() => setLang(l)}
              className={`rounded px-2 py-0.5 text-[12px] ${lang === l ? "bg-overlay-hover text-slate-100" : "text-slate-500 hover:text-slate-200"}`}
            >
              {l === "en" ? "English" : "Deutsch"}
            </button>
          ))}
        </div>
      </Setting>
    </>
  );
}

/**
 * How CodeDeck looks: colour theme and style (the kit's picker, the same in every be spex app, its own
 * headings instead of a label beside it), then how loud events are.
 */
function ThemeSettings() {
  return (
    <>
      <h3 className="mb-1 font-semibold text-slate-100">{t("Theme")}</h3>
      <p className="mb-1 text-[12px] text-slate-500">
        {t("The same choice as in every be spex app. A click applies it at once; colours keep their meaning in every theme. For this computer.")}
      </p>
      <ThemeChoice />
      <div className="mt-3">
        <Setting label={t("Events")} note={t("How much a session that asks or is done stands out.")} scope="machine">
          <EventsChoice />
        </Setting>
      </div>
    </>
  );
}

function Notifications() {
  return (
    <>
      <h3 className="mb-1 font-semibold text-slate-100">{t("Notifications")}</h3>
      <Setting label={t("Do not disturb")} note={t("No taskbar and no notification for a while; the window title still counts.")} scope="machine">
        <QuietChoice />
      </Setting>
      <Setting label={t("Tell me when I look elsewhere")} note={t("While CodeDeck is hidden or another window has the focus.")} scope="machine">
        <AttentionChoice />
      </Setting>
    </>
  );
}

/**
 * How the file list shows a project (docs/DATEISPALTE.md): the same switches as its quick settings,
 * and the names hidden in every project, one per line (a name hides it at any depth, a path with a
 * slash only that one). A project can show one of them again from its context menu.
 */
function FilesAndFolders() {
  const [settings, change] = useFileSettings();
  const [text, setText] = useState(settings.defaults.join("\n"));
  useEffect(() => setText(settings.defaults.join("\n")), [settings.defaults]);
  const save = () => change({ defaults: [...new Set(text.split("\n").map((l) => l.trim()).filter(Boolean))] });
  const check = (on: boolean, flip: () => void) => <input type="checkbox" checked={on} onChange={flip} />;
  return (
    <>
      <h3 className="mb-1 font-semibold text-slate-100">{t("Files and folders")}</h3>
      <Setting label={t("Hidden things")} note={t("Hidden files and folders show faded, or not at all.")} scope="machine">
        <select value={settings.look} onChange={(e) => change({ look: e.target.value as "dim" | "hide" })} className="rounded border border-overlay-line bg-base px-1.5 py-0.5">
          <option value="dim">{t("faded")}</option>
          <option value="hide">{t("not shown")}</option>
        </select>
      </Setting>
      <Setting label={t("Hide what git ignores")} note={t("Folders like node_modules or target, as the project's .gitignore says.")} scope="machine">
        {check(settings.gitIgnored, () => change({ gitIgnored: !settings.gitIgnored }))}
      </Setting>
      <Setting label={t("Hidden in every project")} note={t("One name per line: a name hides it in any folder, a path with a slash only that one. A project shows one again from its menu.")} scope="machine">
        <textarea value={text} onChange={(e) => setText(e.target.value)} onBlur={save} rows={4} spellCheck={false} className="w-48 rounded border border-overlay-line bg-base px-1.5 py-1 font-mono text-[12px]" />
      </Setting>
      <Setting label={t("Keep the dots of the sessions until the commit")} note={t("Otherwise a file's dot in the colour of the session that wrote it goes after two minutes.")} scope="machine">
        {check(settings.keepDots, () => change({ keepDots: !settings.keepDots }))}
      </Setting>
      <Setting label={t("Mark files with @ai hints")} note={t("An @ beside files that hold hints for the AI.")} scope="machine">
        {check(settings.hints, () => change({ hints: !settings.hints }))}
      </Setting>
      <ScratchExpiry />
      <GuideNames />
    </>
  );
}

/**
 * Expiry of scratch files (U8.5): whether old ones go to the trash by themselves, and after how many
 * days per kind (0: never). Kept, attached, unseen files and those named in a guide file stay.
 */
function ScratchExpiry() {
  const [rules, change] = useExpiry();
  const kinds: [ScratchKind, string][] = [
    ["draft", t("Drafts")],
    ["image", t("Images")],
    ["script", t("Scripts")],
    ["data", t("Data")],
    ["backup", t("Backups")],
    ["other", t("Other files")],
  ];
  return (
    <>
      <Setting
        label={t("Tidy up the scratch folder by itself")}
        note={t("Old files go to the trash, where they can be brought back; the bell tells you. Files you keep, attach, have not seen yet or name in a guide file stay.")}
        scope="machine"
      >
        <input type="checkbox" checked={rules.on} onChange={() => change({ ...rules, on: !rules.on })} />
      </Setting>
      {rules.on && (
        <Setting label={t("After how many days")} note={t("Per kind of file; 0 means never.")} scope="machine">
          <span className="grid grid-cols-[auto_auto] items-center gap-x-2 gap-y-1 text-[12px]">
            {kinds.map(([kind, label]) => (
              <label key={kind} className="contents">
                <span className="text-slate-400">{label}</span>
                <input
                  type="number"
                  min={0}
                  max={365}
                  value={rules.days[kind]}
                  onChange={(e) => change({ ...rules, days: { ...rules.days, [kind]: Math.max(0, Math.min(365, Number(e.target.value) || 0)) } })}
                  className="w-16 rounded border border-overlay-line bg-base px-1.5 py-0.5 text-right tabular-nums"
                />
              </label>
            ))}
          </span>
        </Setting>
      )}
    </>
  );
}

/**
 * Which names make a guide file (U8.2): per role, separated by commas; empty means the usual names.
 * The AI tool's own instruction files always count. A project chooses its own from the file list.
 */
function GuideNames() {
  const [names, setNames] = useState<Partial<Record<GuideRole, string[]>>>({});
  useEffect(() => {
    const read = () => void machineSettings().then((m) => setNames((m.guides as Partial<Record<GuideRole, string[]>> | undefined) ?? {})).catch(() => {});
    read();
    return onSettingsChanged(read);
  }, []);
  const save = (role: GuideRole, text: string) => {
    const list = [...new Set(text.split(",").map((n) => n.trim()).filter(Boolean))];
    const next = { ...names };
    if (list.length) next[role] = list;
    else delete next[role];
    setNames(next);
    void setMachineSetting("guides", Object.keys(next).length ? next : null);
  };
  return (
    <>
      <h4 className="mt-5 mb-0.5 font-semibold text-slate-100">{t("Guide files")}</h4>
      <p className="mb-1 text-[12px] text-slate-500">
        {t("Files that steer the work with the AI. They stand at the top of the file list with their own symbol. Names separated by commas; a name counts in the top folder, a path with a slash only there. A project chooses its own from the menu of a file.")}
      </p>
      {(Object.keys(GUIDE_ROLES) as GuideRole[]).map((role) => {
        const Icon = GUIDE_ROLES[role].icon;
        return (
          <Setting
            key={role}
            label={GUIDE_ROLES[role].label()}
            note={role === "instructions" ? `${GUIDE_ROLES[role].says()}. ${t("The files your AI tool reads always count; names here count in every folder.")}` : GUIDE_ROLES[role].says()}
            scope="machine"
          >
            <label className="flex items-center gap-1.5">
              <Icon className="size-4 text-ai" />
              <input
                key={(names[role] ?? []).join(",")}
                defaultValue={(names[role] ?? []).join(", ")}
                placeholder={GUIDE_DEFAULTS[role].join(", ")}
                onBlur={(e) => e.target.value !== (names[role] ?? []).join(", ") && save(role, e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                spellCheck={false}
                aria-label={GUIDE_ROLES[role].label()}
                className="w-48 rounded border border-overlay-line bg-base px-1.5 py-0.5 font-mono text-[12px] placeholder:text-slate-600"
              />
            </label>
          </Setting>
        );
      })}
    </>
  );
}

/** One labelled line of an account's card: the label beside the value, above it when narrow. */
function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="pt-0.5 text-[12px] text-slate-500">{label}</dt>
      <dd className="min-w-0 pb-1.5 sm:pb-0">{children}</dd>
    </>
  );
}

/** One account as a card: name, mark and colour on top, below in labelled lines its folder, the
 *  hooks (with the approval where the tool asks for one) and the desktop app's profile (step 3.2). */
function AccountCard({ account, profiles, connection, harness }: { account: Account; profiles: string[]; connection: Connection | undefined; harness: HarnessInfo }) {
  const hooks = useConnections();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Connected to a tool that runs new hooks only once approved: the way to it follows at once
  const [reviewing, setReviewing] = useState(false);
  const run = async (task: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };
  const connect = (install: boolean) =>
    run(async () => {
      const all = await setHarnessConnection(account.harness, account.dir, install);
      hooks.update(all);
      const review = all.find((c) => c.harness === account.harness && c.dir === account.dir)?.review;
      if (install && harness.hookReview && review && review.approved < review.of) setReviewing(true);
    });
  const elsewhere = account.connected && !!connection?.other;
  const button = "shrink-0 rounded-md px-2.5 py-0.5 text-[12px] font-medium disabled:opacity-40";
  const [name, setName] = useState(account.name);
  const [confirm, setConfirm] = useState(false);
  const [picking, setPicking] = useState(false);
  useEffect(() => setName(account.name), [account.name]);
  const home = (p: string) => p.replace(/^\/home\/[^/]+/, "~");
  const options = [...new Set([...profiles, ...(account.desktopProfile ? [account.desktopProfile] : [])])];
  // Whole class names: Tailwind finds only those it can read in the source
  const [text, dot, state] = elsewhere
    ? ["text-changed", "bg-changed", t("Connected to another CodeDeck")]
    : account.connected
      ? ["text-added", "bg-added", t("Connected")]
      : ["text-slate-400", "bg-slate-600", t("Not connected")];
  return (
    <li className="rounded-lg border border-overlay-line p-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {/* A hexagon: accounts never look like projects (circles) or sessions */}
        <button type="button" title={t("Change mark and colour…")} onClick={() => setPicking(true)} className="mark-switch flex shrink-0">
          <AccountMark account={account} size={22} />
        </button>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => name !== account.name && void setAccount(account.dir, "name", name)}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          aria-label={t("Name")}
          className="min-w-[8rem] flex-1 basis-40 rounded-md border border-overlay-line bg-base px-2 py-0.5 text-slate-100 outline-none focus:border-slate-500 sm:max-w-[16rem]"
        />
        {/* Said in words: the button names the action, the dot and word the state */}
        <span className={`ml-auto flex items-center gap-1.5 text-[11px] font-medium ${text}`}>
          <span className={`size-2 rounded-full ${dot}`} />
          {state}
        </span>
      </div>
      <dl className="mt-3 grid grid-cols-1 gap-x-4 gap-y-1.5 sm:grid-cols-[8.5rem_minmax(0,1fr)]">
        <Field label={t("Configuration folder")}>
          <span className="selectable font-mono text-[12px] break-all text-slate-300" title={connection?.settings}>
            {home(account.dir)}
          </span>
        </Field>
        <Field label={t("Hooks")}>
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {elsewhere && connection?.other && (
              <span className="min-w-0 text-[12px] text-slate-400" title={t("Every CodeDeck that is running hears them anyway: switch only if that one is gone or should not be used.")}>
                <T text="run {other}" other={<code className="selectable font-mono text-[11px] break-all text-changed">{connection.other}</code>} />
              </span>
            )}
            {connection?.other && (
              <button type="button" disabled={busy} title={t("Its hooks then run this CodeDeck instead")} onClick={() => void connect(true)} className={`${button} border border-overlay-line hover:bg-overlay-hover`}>
                {t("Switch to this CodeDeck")}
              </button>
            )}
            {account.connected ? (
              <button type="button" disabled={busy} onClick={() => void connect(false)} className={`${button} border border-overlay-line hover:bg-overlay-hover`}>
                {t("Disconnect")}
              </button>
            ) : (
              <button type="button" disabled={busy || !live} onClick={() => void connect(true)} className={`${button} bg-brand-fill text-on-accent hover:bg-brand-fill-hover`}>
                {t("Connect")}
              </button>
            )}
          </span>
        </Field>
        {account.connected && harness.hookReview && connection?.review && (
          <Field label={t("Approval")}>
            <ReviewState review={connection.review} harness={harness} onApprove={() => setReviewing(true)} />
          </Field>
        )}
        {harness.capabilities.desktopProfiles && (
          <Field label={t("Desktop App Profile")}>
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <select
                value={account.desktopProfile ?? ""}
                onChange={(e) => void setAccount(account.dir, "desktopProfile", e.target.value || null)}
                aria-label={t("Desktop App Profile")}
                className="max-w-full min-w-0 rounded-md border border-overlay-line bg-base px-1.5 py-0.5 text-slate-200"
              >
                <option value="">{t("the app's default")}</option>
                {options.map((p) => (
                  <option key={p} value={p}>
                    {home(p)}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={busy || !live}
                title={t("Starts the desktop app with a folder of its own. Sign in there with this account; CodeDeck keeps the profile for it.")}
                onClick={() => void run(() => createDesktopProfile(account.dir))}
                className="action-text text-[12px] text-slate-300 disabled:opacity-40"
              >
                {t("Create a new profile…")}
              </button>
            </span>
          </Field>
        )}
      </dl>
      {error && <p className="selectable mt-2 text-[12px] text-problem">{error}</p>}
      {account.kind !== "used" && (
        <div className="mt-2 flex justify-end">
          {confirm ? (
            <span className="flex flex-wrap items-center justify-end gap-2 text-[12px]">
              <span className="text-changed">{t("Move {folder} to the trash?", { folder: home(account.dir) })}</span>
              <button type="button" onClick={() => void trashAccount(account.dir)} className="rounded-md bg-problem px-2 py-0.5 text-white">
                {t("Move to trash")}
              </button>
              <button type="button" onClick={() => setConfirm(false)} className="rounded-md border border-overlay-line px-2 py-0.5 text-slate-300">
                {t("Cancel")}
              </button>
            </span>
          ) : (
            <button type="button" onClick={() => setConfirm(true)} className="action-text text-[12px] text-slate-400">
              {t("Delete folder…")}
            </button>
          )}
        </div>
      )}
      {reviewing && connection && <ReviewDialog harness={harness} account={account.dir} command={connection.command} onClose={() => setReviewing(false)} />}
      {picking && (
        <MarkPicker
          name={account.name}
          color={account.color}
          mark={account.mark ? { ...account.mark, color: account.color } : { kind: "letter", color: account.color }}
          shape="hexagon"
          note={t("Shows at the projects and AI sessions of this account")}
          onCancel={() => setPicking(false)}
          onDone={(mark) => {
            // The colour is the account's own, the mark keeps only its sign
            if (mark?.color && mark.color !== account.color) void setAccount(account.dir, "color", mark.color);
            // The letter is kept as a choice: without one the account wears its tool's sign
            void setAccount(account.dir, "mark", mark ? (mark.kind === "letter" ? { kind: "letter" } : { kind: mark.kind, value: mark.value }) : null);
            setPicking(false);
          }}
        />
      )}
    </li>
  );
}

/** Approved in the tool, or what is still to do there. */
function ReviewState({ review, harness, onApprove }: { review: { approved: number; of: number }; harness: HarnessInfo; onApprove: () => void }) {
  const done = review.approved >= review.of;
  return (
    <p className={`flex flex-wrap items-center gap-x-2 text-[12px] ${done ? "text-added" : "text-changed"}`}>
      <span>
        {done
          ? t("Hooks approved in {tool}", { tool: harness.shortName })
          : review.approved === 0
            ? t("Hooks not approved in {tool} yet: it does not run them", { tool: harness.shortName })
            : t("{n} of {m} hooks approved in {tool}", { n: review.approved, m: review.of, tool: harness.shortName })}
      </span>
      {!done && (
        <button type="button" onClick={onApprove} className="action-text text-[12px]">
          {t("Approve now…")}
        </button>
      )}
    </p>
  );
}

/**
 * Right after connecting a tool that runs new hooks only once approved: how, a way to open the
 * tool, and the approval as it comes (read again every two seconds).
 */
function ReviewDialog({ harness, account, command, onClose }: { harness: HarnessInfo; account: string; command: string; onClose: () => void }) {
  const hooks = useConnections();
  const [error, setError] = useState<string | null>(null);
  const review = hooks.setups?.find((c) => c.harness === harness.id && c.dir === account)?.review ?? null;
  const done = !!review && review.approved >= review.of;
  useEffect(() => {
    if (done) return;
    const timer = window.setInterval(() => void harnessConnections().then(hooks.update).catch(() => {}), 2000);
    return () => window.clearInterval(timer);
  }, [done, hooks.update]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const code = (text: string) => <code className="font-mono text-[12px] text-slate-100">{text}</code>;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={t("Approve the hooks in {tool}", { tool: harness.shortName })} className="surface-overlay flex w-[440px] max-w-full flex-col gap-3 rounded-xl p-4 text-[13px] text-slate-300">
        <h2 className="text-[14px] font-semibold text-slate-100">{t("Approve the hooks in {tool}", { tool: harness.shortName })}</h2>
        <p>
          <T text="{tool} runs CodeDeck's hooks only once you approved them. Open {tool}, type {where}, approve the hooks that run {command}, and quit it again." tool={harness.shortName} where={code(harness.hookReview ?? "")} command={code(command)} />
        </p>
        <p className={`flex items-center gap-2 text-[12px] font-medium ${done ? "text-added" : "text-changed"}`}>
          <span className={`size-2 rounded-full ${done ? "bg-added" : "animate-pulse bg-changed"}`} />
          {done ? t("All approved: CodeDeck hears {tool} now.", { tool: harness.shortName }) : review ? t("{n} of {m} approved, waiting…", { n: review.approved, m: review.of }) : t("Waiting…")}
        </p>
        {error && <p className="selectable text-[12px] text-problem">{error}</p>}
        <div className="flex justify-end gap-2">
          {!done && (
            <button type="button" onClick={() => void reviewHooks(harness.id, account).catch((e) => setError(String(e)))} className="rounded-md bg-brand-fill px-3 py-1 text-[12px] font-medium text-on-accent hover:bg-brand-fill-hover">
              {t("Open {tool} now", { tool: harness.shortName })}
            </button>
          )}
          <button type="button" onClick={onClose} className="rounded-md border border-overlay-line px-3 py-1 text-[12px] hover:bg-overlay-hover">
            {done ? t("Done") : t("Later")}
          </button>
        </div>
      </div>
    </div>
  );
}

/** How one tool stands, in a dot and a few words: the same on the overview and on its page. */
function toolState(h: HarnessInfo, accounts: Account[], setups: Connection[]): [string, string] {
  const own = accounts.filter((a) => a.harness === h.id);
  const connected = own.filter((a) => a.connected);
  const unapproved = h.hookReview ? setups.filter((c) => c.harness === h.id && c.installed && c.review && c.review.approved < c.review.of).length : 0;
  if (!own.length) return ["bg-slate-600", t("No configuration found")];
  if (!connected.length) return ["bg-slate-500", own.length === 1 ? t("1 account, not connected") : t("{n} accounts, none connected", { n: own.length })];
  if (unapproved) return ["bg-changed", t("{n} of {m} connected, hooks still to approve", { n: connected.length, m: own.length })];
  return ["bg-added", t("{n} of {m} connected", { n: connected.length, m: own.length })];
}

/**
 * "Coding agents" itself: what connecting does, in two sentences, and every tool as a card with
 * its state and accounts; a card opens the tool's own page (one per tool, the list stays short).
 */
function Tools({ harnesses, open }: { harnesses: HarnessInfo[]; open: (id: string) => void }) {
  const hooks = useConnections();
  const accounts = useAccounts();
  return (
    <>
      <p className="mb-4 max-w-prose text-[12px] text-slate-400">
        {t("CodeDeck learns from your coding agents through their hooks: which session works where, what it writes, when it asks. Each configuration of an agent is an account with a name, mark and colour of its own.")}
      </p>
      <ul className="flex flex-col gap-2">
        {harnesses.map((h) => {
          const [tone, words] = toolState(h, accounts, hooks.setups ?? []);
          const own = accounts.filter((a) => a.harness === h.id);
          return (
            <li key={h.id}>
              <button type="button" onClick={() => open(h.id)} className="flex w-full flex-col gap-1.5 rounded-lg border border-overlay-line p-3 text-left hover:bg-overlay-hover/60">
                <span className="flex w-full flex-wrap items-center gap-x-2 gap-y-1">
                  <span className={`size-2 shrink-0 rounded-full ${tone}`} />
                  <span className="font-medium text-slate-100">{h.name}</span>
                  <span className="ml-auto text-[12px] text-slate-400">{words}</span>
                </span>
                {own.length > 0 && (
                  <span className="flex flex-wrap gap-x-3 gap-y-1 pl-4">
                    {own.map((a) => (
                      <span key={a.dir} className="flex items-center gap-1.5 text-[12px] text-slate-300">
                        <AccountMark account={a} size={14} />
                        {a.name}
                      </span>
                    ))}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
      <StartRules />
    </>
  );
}

/** One tool's page: its state, a sentence on connecting (the details folded away), its accounts. */
function ToolPage({ harness: h }: { harness: HarnessInfo }) {
  const hooks = useConnections();
  const accounts = useAccounts();
  const [profiles, setProfiles] = useState<string[]>([]);
  useEffect(() => void (h.capabilities.desktopProfiles ? desktopProfiles().then(setProfiles) : undefined), [h.capabilities.desktopProfiles]);
  const own = accounts.filter((a) => a.harness === h.id);
  const command = hooks.setups?.find((c) => c.harness === h.id)?.command;
  const [tone, words] = toolState(h, accounts, hooks.setups ?? []);
  const code = (text: string) => <code className="font-mono text-[11px] break-all">{text}</code>;
  return (
    <>
      <header className="mb-1 flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 className="text-[15px] font-semibold text-slate-100">{h.name}</h3>
        <span className="flex items-center gap-1.5 text-[12px] text-slate-400">
          <span className={`size-2 rounded-full ${tone}`} />
          {words}
        </span>
      </header>
      <p className="max-w-prose text-[12px] text-slate-400">
        {t("Connect each account whose sessions CodeDeck should follow.")}
        {h.hookReview && ` ${t("{tool} runs CodeDeck's hooks only once you approved them there.", { tool: h.shortName })}`}
      </p>
      <details className="mt-1 mb-4 max-w-prose text-[12px] text-slate-500">
        <summary className="action-text w-fit cursor-pointer text-slate-400">{t("What connecting does")}</summary>
        <p className="mt-1">
          <T
            text="Connecting adds hooks to its settings that run {command}: they tell CodeDeck which AI session works where and which files it writes, and let CodeDeck keep a snapshot before the first write of a turn. Nothing else in the file changes; the file as it was is kept next to it."
            command={code(command ?? "codedeck hook")}
          />
          {h.connectAlso && ` ${t(h.connectAlso)}`}
        </p>
        {h.hookReview && (
          <p className="mt-1">
            <T
              text="{tool} runs new hooks only after you approved them: after connecting, type {where} in {tool} once and approve those that run {command}. The same again when the command changes (another CodeDeck installation)."
              tool={h.shortName}
              where={code(h.hookReview)}
              command={code(command ?? "codedeck hook")}
            />
          </p>
        )}
      </details>
      {own.length ? (
        <ul className="flex flex-col gap-3">
          {own.map((a) => (
            <AccountCard key={a.dir} account={a} profiles={profiles} harness={h} connection={hooks.setups?.find((c) => c.harness === a.harness && c.dir === a.dir)} />
          ))}
        </ul>
      ) : (
        <p className="py-3 text-[12px] text-slate-500">{t("No configuration found.")}</p>
      )}
    </>
  );
}
