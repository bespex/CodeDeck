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
    if (f.role === "ideas" && adds.length) {
      const first = adds.find((l) => l.text.trim() && !l.text.startsWith("# ") && !l.text.startsWith("<!--")) ?? adds[0];
      emit("ideas", path, { at: first, snippet: first.text });
    }
    if (f.role === "roadmap" || f.role === "tasks")
      for (const l of adds) if (/^\s*[-*]\s+\[x\]\s+\S/i.test(l.text) || /^\s*Status:\s*(erledigt|done)\b/i.test(l.text)) emit("plan-done", path, { at: l, snippet: l.text });
  },
};
