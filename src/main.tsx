import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import OverviewApp, { START_PAGE } from "./components/OverviewApp";
import { isOverview, isSettings, isWelcome, panelView } from "./backend";
import Welcome from "./components/Welcome";
import { StoreProblems } from "./components/StoreProblems";
import { Boundary, Failures } from "./components/Failures";
import { About, SettingsWindow, Shortcuts } from "./components/Dialogs";
import { lang, onLang } from "./i18n";
import "./index.css";
import "./theme";

// The window with the focus is fully in colour; the others step back (see `.inactive` in index.css).
// Not the overview: it is the radar beside the work and rarely has the focus
const focused = () => document.documentElement.classList.toggle("inactive", !isOverview && !document.hasFocus());
window.addEventListener("focus", focused);
window.addEventListener("blur", focused);
focused();

// The right mouse button belongs to CodeDeck (menus on commits and files will come), not to the
// web view's menu with Reload and Inspect. Text fields keep theirs for copy and paste, and so
// does selected text; Shift + right click still opens it, for the developer tools.
document.addEventListener("contextmenu", (e) => {
  const target = e.target as HTMLElement;
  const editable = target.closest("input, textarea, [contenteditable=true]");
  const selection = window.getSelection()?.toString();
  if (!editable && !selection && !e.shiftKey) e.preventDefault();
});

// A drag nobody here takes ends without a drop. The web view would otherwise open a dropped file or
// link in the window itself, in place of CodeDeck: a file from the file manager, or a row of the file
// list (it carries its files for other programs) let go beside a folder. The handlers of the page
// run first and claim the drag with `preventDefault`.
window.addEventListener("dragover", (e) => {
  if (e.defaultPrevented || !e.dataTransfer) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = "none";
});
window.addEventListener("drop", (e) => e.preventDefault());

/** The app, drawn anew in a new language: what lives outside the components (module state) stays. */
function Root() {
  const [current, setCurrent] = useState(lang);
  useEffect(() => onLang(() => setCurrent(lang)), []);
  useEffect(() => void (document.documentElement.lang = current), [current]);
  // The overview of all projects is a window of its own without a project (docs/UEBERSICHT.md)
  if (isWelcome) return <Welcome key={current} />;
  if (isSettings) return <SettingsWindow key={current} />;
  if (panelView === "about") return <About key={current} />;
  if (panelView === "shortcuts") return <Shortcuts key={current} />;
  return (
    <>
      {isOverview ? (
        <Boundary name="CodeDeck">
          <OverviewApp key={current} inWindow={START_PAGE} />
        </Boundary>
      ) : (
        <App key={current} />
      )}
      <StoreProblems key={`problems-${current}`} />
      <Failures key={`failures-${current}`} />
    </>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
