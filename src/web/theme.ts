// Light or dark for the web view (user, 2026-12-17): chosen in ☰, kept in this browser; "system"
// follows the device. Set before the first picture (main.tsx), so nothing flashes.
export type Theme = "light" | "dark" | "system";

const KEY = "codedeck.web.theme";
const darkQuery = window.matchMedia("(prefers-color-scheme: dark)");

export function theme(): Theme {
  const saved = localStorage.getItem(KEY);
  return saved === "light" || saved === "dark" ? saved : "system";
}

/** Puts the theme on the page: `data-theme` for the styles, the colour of the phone's bars. */
export function applyTheme() {
  const chosen = theme();
  const dark = chosen === "dark" || (chosen === "system" && darkQuery.matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#202328" : "#ffffff");
  (window as unknown as { CodeDeckAndroid?: { setTheme?: (dark: boolean) => void } }).CodeDeckAndroid?.setTheme?.(dark);
}

export function setTheme(next: Theme) {
  if (next === "system") localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, next);
  applyTheme();
}

darkQuery.addEventListener("change", applyTheme);
