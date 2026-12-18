import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
// @ts-expect-error type error without @types/node package
import process from "node:process";

const host = process.env.TAURI_DEV_HOST;

// https://vite.dev/config/
export default defineConfig(() => ({
  plugins: [react(), tailwindcss()],

  // The app loads its script from disk, not over a network: one chunk of about 1.2 MB costs a few
  // milliseconds to parse, so the 500 kB warning meant for web pages only adds noise to the build
  // Two pages: the windows (index.html) and the web view devices in the local network open, served
  // by CodeDeck itself (web.html, docs/WEBZUGRIFF.md)
  build: {
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      input: { main: "index.html", web: "web.html" },
    },
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: "ws", host, port: 1421 } : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
}));
