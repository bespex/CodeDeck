// The web view: deck sessions from a phone, tablet or Chromebook in the local network
// (docs/WEBZUGRIFF.md 5). Served by CodeDeck's own web server; in the preview (`/web.html` on the
// Vite server) it runs on made-up sessions.
import { createRoot } from "react-dom/client";
import "./web.css";
import { applyTheme } from "./theme";

applyTheme();
import { App } from "./App";
import { PREVIEW } from "./api";

createRoot(document.getElementById("root") as HTMLElement).render(<App />);

// Installable as an app (T139): the service worker keeps the page on the device. Not in the preview,
// where a kept page would hide what Vite serves anew.
if (!PREVIEW && "serviceWorker" in navigator) void navigator.serviceWorker.register("/web-sw.js", { scope: "/" });
