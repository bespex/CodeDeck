// This machine's settings, read once for the window and again when any window changed them. Before,
// the file list, the scratch expiry, the theme and the language each read them on every change.

import { machineSettings, onSettingsChanged } from "./backend";
import { store } from "./store";

export type MachineSettings = Record<string, unknown>;

const machine = store<MachineSettings | null>(null);
const read = () => machineSettings().then(machine.set).catch(() => {});

let started = false;

/** Calls `use` with the settings as soon as they are known, and again after every change; how to stop. */
export function followMachine(use: (settings: MachineSettings) => void): () => void {
  if (!started && typeof window !== "undefined") {
    started = true;
    void read();
    onSettingsChanged(() => void read());
  }
  const now = machine.get();
  if (now) use(now);
  return machine.subscribe(() => {
    const next = machine.get();
    if (next) use(next);
  });
}
