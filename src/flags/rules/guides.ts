// Layer 1, guide files: what the AI wrote into its own instructions and into the plan. Which file
// has which role comes from the project (Settings → Files and folders, U8.2).

import type { Rule } from "../types.ts";

export const guides: Rule = {
  id: "guides",
  layer: 1,
  about: "Instructions changed, written into the ideas, steps or stages of the plan marked as done",
  file: (f, emit) => {
    const { adds, dels, path } = f;
    if (f.role === "instructions" && (adds.length || dels.length)) emit("guide", path, { at: adds[0] ?? dels[0], detail: `+${f.file.added} −${f.file.removed}` });
    // A new idea in the TODO file, by its id (`- I4 …`); moved, not new, when the same id went out
    if (f.role === "tasks") {
      const idea = (text: string) => /^[-*]\s+(?:\[[ ~]\]\s+)?\*{0,2}(I\d+)\b/.exec(text)?.[1];
      const gone = new Set(dels.map((l) => idea(l.text)));
      const first = adds.find((l) => idea(l.text) && !gone.has(idea(l.text)));
      if (first) emit("ideas", path, { at: first, snippet: first.text });
    }
    if (f.role === "roadmap" || f.role === "tasks") {
      for (const l of adds) if (/^\s*[-*]\s+\[x\]\s+\S/i.test(l.text) || /^\s*Status:\s*(erledigt|done)\b/i.test(l.text)) emit("plan-done", path, { at: l, snippet: l.text });
      // More ticks on a stage's order line than before: a task marked as done there
      const ticks = (lines: typeof adds) => lines.filter((l) => /^(Reihenfolge|Order):/.test(l.text)).reduce((n, l) => n + (l.text.match(/[✓✔]/g)?.length ?? 0), 0);
      const line = adds.find((l) => /^(Reihenfolge|Order):.*[✓✔]/.test(l.text));
      if (line && ticks(adds) > ticks(dels)) emit("plan-done", path, { at: line, snippet: line.text });
    }
  },
};
