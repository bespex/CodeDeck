// The web view as an installed app (docs/WEBZUGRIFF.md, T139): keeps the page and its scripts on the
// device, so the app opens at once, also before the computer answers. What the sessions say is never
// kept: /api/ and the project files (/f/) always go to the computer.
const SHELL = "codedeck-shell-v1";

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin || url.pathname.startsWith("/api/") || url.pathname.startsWith("/f/")) return;

  // The page: the computer's newest, else the one kept
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok && url.pathname === "/") {
            const copy = res.clone();
            void caches.open(SHELL).then((cache) => cache.put("/", copy));
          }
          return res;
        })
        .catch(() => caches.match("/").then((kept) => kept ?? Response.error())),
    );
    return;
  }

  // Scripts and styles carry a hash in their name: once kept, they stay right
  if (url.pathname.startsWith("/assets/") || url.pathname.startsWith("/web-icon-")) {
    event.respondWith(
      caches.match(req).then(
        (kept) =>
          kept ??
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              void caches.open(SHELL).then((cache) => cache.put(req, copy));
            }
            return res;
          }),
      ),
    );
  }
});
