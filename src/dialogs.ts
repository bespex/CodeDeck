// Which dialog is open over the window: About, keyboard shortcuts, the tour (the settings are a
// window of their own, `openSettings`). One at a time; any
// component can open one, `Dialogs` in `App` shows it.

import { store } from "./store";

export type SettingsSection = "general" | "interface" | "theme" | "notifications" | "files" | "tools" | "web";
export type DialogState = { kind: "about" } | { kind: "shortcuts" } | { kind: "windowHelp" } | null;

const dialog = store<DialogState>(null);

export const openDialog = (next: DialogState) => dialog.set(next);
export const closeDialog = () => openDialog(null);

export const useDialog = dialog.use;
