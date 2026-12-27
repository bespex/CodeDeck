// The conversation model (src/talkModel.ts): turns built from what a holder tells.
//
//   node --experimental-strip-types --test tools/talk-test.mjs

import assert from "node:assert/strict";
import { test } from "node:test";
import { talkOf, taken, answerOf, asidesOf, writtenIn, workOf, waitingOn, busy, draftsIn, resultsOf, pagesIn, spanOf, clockOf, sessionToShow, diffModels, takeOffer, offeredByAll, compactModelNames, splitModels, groupModelChoices, GO_ON, EMPTY_TALK } from "../src/talkModel.ts";
import { inLanguage } from "../src/userLanguage.ts";
import { silent } from "../src/pendingModel.ts";

const asked = (text) => ({ kind: "asked", text, images: 0 });
const text = (t, parent = null) => ({ kind: "text", text: t, parent });
const piece = (t, parent = null) => ({ kind: "piece", text: t, parent });
const step = (id, what, title, file = null, parent = null) => ({ kind: "step", id, parent, what, title, file, detail: null });
const stepDone = (id, failed = false) => ({ kind: "step_done", id, output: "out", failed });
const done = (extra = {}) => ({ kind: "turn_done", ok: true, stopped: false, error: null, ...extra });
const permission = { about: "permission", title: "Bash", text: "cargo test", file: null, reason: null, offers: [] };

test("a turn runs from its prompt to its end, pieces become the whole text", () => {
  let talk = talkOf([asked("Do it"), piece("Wor"), piece("king")]);
  assert.equal(talk.turns.length, 1);
  assert.equal(talk.turns[0].writing, "Working");
  assert.equal(busy(talk), true);
  talk = taken(talk, text("Working on it."));
  assert.equal(talk.turns[0].writing, "");
  talk = taken(taken(talk, text("Done.")), done());
  assert.equal(busy(talk), false);
  assert.equal(answerOf(talk.turns[0]), "Done.");
  assert.deepEqual(asidesOf(talk.turns[0]), ["Working on it."]);
});

test("the files of a turn are those it wrote, each once; a subagent's words are no answer", () => {
  const talk = talkOf([
    asked("Change"),
    step("1", "read", "a.rs", "/p/a.rs"),
    stepDone("1"),
    step("2", "write", "a.rs", "/p/a.rs"),
    stepDone("2"),
    step("3", "agent", "Find tests"),
    step("4", "command", "grep test", null, "3"),
    piece("sub", "3"),
    text("found two", "3"),
    step("5", "write", "b.rs", "/p/b.rs"),
    step("6", "write", "a.rs", "/p/a.rs"),
    step("7", "write", "c.rs", "/p/c.rs"),
    stepDone("7", true),
  ]);
  const turn = talk.turns[0];
  assert.deepEqual(writtenIn(turn), ["/p/a.rs", "/p/b.rs"]);
  assert.equal(turn.writing, "");
  assert.equal(answerOf(turn), null);
  const work = workOf(turn);
  assert.deepEqual([work.steps, work.files, work.commands, work.agents], [7, 2, 1, 1]);
  // The latest step still going
  assert.equal(work.running?.id, "6");
});

test("a request waits until it is settled; the end of the turn settles what is left", () => {
  let talk = talkOf([asked("Test"), step("1", "command", "cargo test"), { kind: "request", id: "r1", step: "1", ask: permission }]);
  assert.equal(waitingOn(talk)?.id, "r1");
  talk = taken(talk, { kind: "settled", id: "r1" });
  assert.equal(waitingOn(talk), null);
  talk = taken(talk, { kind: "request", id: "r2", step: null, ask: permission });
  talk = taken(talk, done({ stopped: true }));
  assert.equal(waitingOn(talk), null);
  assert.equal(talk.turns[0].done?.stopped, true);
  assert.equal(talk.turns[0].steps[0].done, true);
});

test("queued prompts wait and leave the queue when asked or taken back", () => {
  let talk = talkOf([asked("One"), { kind: "queued", id: "q1", text: "Two" }, { kind: "queued", id: "q2", text: "Three" }, { kind: "unqueued", id: "q2" }]);
  assert.deepEqual(talk.queued, [{ id: "q1", text: "Two" }]);
  assert.deepEqual(talk.back, []);
  talk = taken(talk, { kind: "unqueued", id: "q1", back: true });
  assert.deepEqual(talk.back, [{ id: "q1", text: "Two" }]);
  talk = talkOf([asked("One"), { kind: "queued", id: "q1", text: "Two" }]);
  talk = [done(), { kind: "unqueued", id: "q1" }, asked("Two")].reduce(taken, talk);
  assert.deepEqual(talk.queued, []);
  assert.deepEqual(talk.turns.map((t) => t.prompt), ["One", "Two"]);
});

test("an interjection goes into the running turn after the steps so far; one meant for it waits marked", () => {
  const step = { kind: "step", id: "s1", parent: null, what: "command", title: "ls", file: null, detail: null };
  let talk = talkOf([asked("One"), step, { kind: "queued", id: "q1", text: "Soon", now: true }]);
  assert.deepEqual(talk.queued, [{ id: "q1", text: "Soon", now: true }]);
  talk = [{ kind: "unqueued", id: "q1" }, { kind: "interjected", text: "Soon", images: 0, at: 5 }].reduce(taken, talk);
  assert.deepEqual(talk.queued, []);
  assert.deepEqual(talk.turns[0].interjected, [{ text: "Soon", images: 0, at: 5, after: 1 }]);
  assert.equal(talk.turns.length, 1);
});

test("facts and state tell model and mode; a state without one keeps it", () => {
  const choice = (id) => ({ id, label: id, more: false });
  const talk = talkOf([{ kind: "facts", models: [choice("a")], modes: [choice("plan")], model: null, mode: "default" }, { kind: "state", model: "a", mode: null }, { kind: "state", model: null, mode: "plan" }]);
  assert.deepEqual([talk.model, talk.mode, talk.models.length], ["a", "plan", 1]);
});

test("the end of the tool closes the running turn, and what comes after opens anew", () => {
  let talk = talkOf([asked("Long"), piece("half"), { kind: "request", id: "r1", step: null, ask: permission }, { kind: "queued", id: "q1", text: "Later" }, { kind: "ended", error: "gone" }]);
  assert.equal(talk.ended, true);
  assert.equal(busy(talk), false);
  assert.equal(waitingOn(talk), null);
  assert.deepEqual(talk.queued, []);
  // Not lost: it goes back into the field
  assert.deepEqual(talk.back, [{ id: "q1", text: "Later" }]);
  // What was being written is kept as said
  assert.equal(answerOf(talk.turns[0]), "half");
  assert.equal(talk.turns[0].done?.error, "gone");
  talk = taken(taken(talk, { kind: "facts", models: [], modes: [], model: null, mode: null }), asked("Again"));
  assert.equal(talk.ended, false);
  assert.equal(talk.turns.length, 2);
});

test("something told before any prompt opens a turn without one; unknown kinds and repeated trouble are left out", () => {
  let talk = talkOf([text("Compacted."), done()]);
  assert.deepEqual([talk.turns.length, talk.turns[0].prompt], [1, ""]);
  talk = [{ kind: "trouble", text: "x" }, { kind: "trouble", text: "x" }, { kind: "from-the-future" }].reduce(taken, talk);
  assert.deepEqual(talk.trouble, ["x"]);
  assert.equal(taken(EMPTY_TALK, { kind: "from-the-future" }), EMPTY_TALK);
});

test("a turn's drafts: folders right below .scratch with something to look at on top", () => {
  const drafts = draftsIn([".scratch/runde/index.html", ".scratch/runde/shots/a.png", ".scratch/runde/b.html", ".scratch/notes.md", ".scratch/handovers/x.md", ".scratch/data/run.json", "src/a.ts"], [".scratch/runde/old.html"]);
  assert.deepEqual(drafts, [{ folder: ".scratch/runde", entries: [".scratch/runde/index.html", ".scratch/runde/b.html"], pictures: [".scratch/runde/shots/a.png"], revised: true }]);
  assert.equal(draftsIn([".scratch/icons/a.svg", ".scratch/icons/b.svg"])[0].pictures.length, 2);
  assert.equal(draftsIn([".scratch/icons/a.svg"])[0].revised, false);
  // In the `.scratch/` of a folder in the project (a project in a folder of several): its draft, with that folder
  assert.deepEqual(draftsIn(["Maillet/.scratch/plan/index.html", "Maillet/.scratch/handovers/x.md", "node_modules/.scratch/a/b.md"]), [
    { folder: "Maillet/.scratch/plan", within: "Maillet", entries: ["Maillet/.scratch/plan/index.html"], pictures: [], revised: false },
  ]);
});

test("coming into the deck from its terminal is noted before the turn that follows", () => {
  const done = { kind: "turn_done", ok: true, stopped: false, error: null, at: 3000 };
  const talk = talkOf([asked("first"), done, { kind: "arrived", at: 5000 }, asked("again"), done]);
  assert.deepEqual(talk.arrivals, [{ before: 1, at: 5000 }]);
  assert.equal(talk.turns.length, 2);
});

test("a draft changed by a command or only further down is the turn's draft, revised", () => {
  const done = { kind: "turn_done", ok: true, stopped: false, error: null, at: 5000 };
  const talk = talkOf([
    { ...asked("go on with the dummy"), at: 1000 },
    step("c1", "command", "python3 - <<EOF"),
    { kind: "step_done", id: "c1", output: null, failed: false },
    { kind: "scratched", changed: ["/p/.scratch/dummy/assets/app.js", "/p/.scratch/run.py"], beside: ["/p/.scratch/dummy/index.html", "/p/.scratch/dummy/notes.txt"] },
    done,
  ]);
  const r = resultsOf(talk, 0, (p) => p.replace("/p/", ""));
  assert.deepEqual(r.drafts, [{ folder: ".scratch/dummy", entries: [".scratch/dummy/index.html", ".scratch/dummy/notes.txt"], pictures: [], revised: true }]);
  // Only what the turn's own steps wrote stands under "Written"
  assert.deepEqual(r.written, []);
  // Something written further down without a top to look at is no draft
  assert.deepEqual(draftsIn([".scratch/data/raw/a.json"]), []);
});

test("the results of a turn: its draft apart from what else it wrote, what it read, ran and was asked", () => {
  const done = (at) => ({ kind: "turn_done", ok: true, stopped: false, error: null, at });
  const talk = talkOf([
    { ...asked("sketch it"), at: 1000 },
    step("s1", "read", "a.ts", "/p/src/a.ts"),
    step("s2", "search", "limit", "/p/src"),
    step("s3", "write", "index.html", "/p/.scratch/sketch/index.html"),
    step("s4", "write", "b.ts", "/p/src/b.ts"),
    step("s5", "read", "b.ts", "/p/src/b.ts"),
    step("s6", "command", "npm test"),
    { kind: "step_done", id: "s6", output: "1 failed", failed: true },
    { kind: "request", id: "r1", step: "s6", ask: { about: "permission", title: "Bash", text: "npm test", file: null, reason: null, offers: [] } },
    { kind: "settled", id: "r1" },
    done(5000),
  ]);
  const r = resultsOf(talk, 0, (p) => p.replace("/p/", ""));
  assert.deepEqual(r.drafts.map((d) => d.folder), [".scratch/sketch"]);
  assert.deepEqual(r.written, ["src/b.ts"]);
  // What it wrote is not also what it read
  assert.deepEqual(r.read, ["src/a.ts", "src"]);
  assert.deepEqual(r.commands, [{ title: "npm test", failed: true, done: true }]);
  assert.deepEqual(r.asked, ["npm test"]);
  // A page named during the turn or right after its end, not one of the next turn or another session
  const pages = [
    { url: "a", session: "s", at: 4000 },
    { url: "b", session: "s", at: 60_000 },
    { url: "c", session: "x", at: 4000 },
    { url: "d", session: "s", at: 500 },
  ];
  assert.deepEqual(pagesIn(talk, 0, "s", pages).map((p) => p.url), ["a", "b"]);
  const later = taken(talk, { ...asked("go on"), at: 30_000 });
  assert.deepEqual(pagesIn(later, 0, "s", pages).map((p) => p.url), ["a"]);
});

test("a span and a clock", () => {
  assert.equal(spanOf(40_000), "40 s");
  assert.equal(spanOf(185_000), "3 min");
  assert.equal(spanOf(3_900_000), "1 h 5 min");
  assert.equal(spanOf(7_200_000), "2 h");
  assert.equal(clockOf(42_000), "0:42");
  assert.equal(clockOf(3_725_000), "1:02:05");
});


test("a project opens with its own session, one from another folder only when chosen", () => {
  const s = (id, started, cwd, more = {}) => ({ id, started, cwd, doors: ["deck"], ...more });
  const own = s("own", 1, "");
  const below = s("below", 2, "src-tauri");
  const above = s("above", 9, "/p/bespex");
  // Started above, works in here right now: still the other folder's
  const visiting = s("visiting", 10, "", { home: "/p/bespex" });
  const terminal = s("terminal", 11, "", { doors: ["terminal"] });
  // In a listed project inside this one (user, 2026-12-24): that project's
  const nested = s("nested", 12, "web", { home: "web", foreign: true });
  const all = [above, visiting, terminal, nested, below, own];
  assert.equal(sessionToShow(all, null)?.id, "below");
  assert.equal(sessionToShow(all, "gone")?.id, "below");
  assert.equal(sessionToShow(all, "above")?.id, "above");
  assert.equal(sessionToShow(all, "nested")?.id, "nested");
  assert.equal(sessionToShow([above, visiting, terminal, nested], null), null);
});

test("what CodeDeck asks names the user's language at its end", () => {
  const german = inLanguage("de", GO_ON);
  assert.ok(german.startsWith(GO_ON) && german.includes("answer in German"));
  // An English interface does not claim that the user writes English
  assert.ok(!inLanguage("en", GO_ON).includes("English"));
});

test("detects added, removed, renamed models and standard changes, and groups variants", () => {
  const m = (id, label, extra = {}) => ({ id, label, more: false, ...extra });
  const before = [
    m("default", "Opus 5.5", { standard: true }),
    m("opus", "Opus 5.5"),
    m("gemini-4-neon-low", "Gemini Neon (Low)"),
    m("gemini-4-neon-high", "Gemini Neon (High)"),
  ];
  // First discovery or identical list: no change
  assert.equal(diffModels([], before), null);
  assert.equal(diffModels(before, before), null);

  const after = [
    m("default", "Opus 6", { standard: true }),
    m("opus", "Opus 6"),
    m("gemini-5-xenon-low", "Gemini Xenon (Low)"),
    m("gemini-5-xenon-high", "Gemini Xenon (High)"),
  ];
  const diff = diffModels(before, after);
  assert.ok(diff);
  assert.deepEqual(diff.standardChanged, { from: "Opus 5.5", to: "Opus 6" });
  assert.deepEqual(diff.renamed, [{ id: "opus", from: "Opus 5.5", to: "Opus 6" }]);
  assert.deepEqual(compactModelNames(diff.added), ["Gemini Xenon (Low, High)"]);
  assert.deepEqual(compactModelNames(diff.removed), ["Gemini Neon (Low, High)"]);
});

test("models are compared per account, and only with what is newer", () => {
  const m = (id, label, extra = {}) => ({ id, label, more: false, ...extra });
  const offer = (at, models) => ({ harness: "tool", at, modes: [], models });
  const v5 = [m("default", "Opus 5.5", { standard: true }), m("opus", "Opus 5.5")];
  const v6 = [m("default", "Opus 5.6", { standard: true }), m("opus", "Opus 5.6")];
  const more = [...v6, m("old", "Opus 5.5", { more: true })];
  // Two accounts with different lists: each is first heard of in silence, in turns nothing changes
  let took = takeOffer({}, "/work", offer(1, more));
  assert.equal(took.changes, null);
  took = takeOffer(took.offers, "/private", offer(2, v6));
  assert.equal(took.changes, null);
  took = takeOffer(took.offers, "/work", offer(3, more));
  assert.equal(took.changes, null);
  // An older conversation shown again says nothing new
  assert.equal(takeOffer(took.offers, "/work", offer(2, v5)), null);
  assert.equal(takeOffer(took.offers, "/work", offer(3, more)), null);
  // Together they offer everything, each once
  assert.deepEqual(offeredByAll(took.offers, "tool").models.map((x) => x.id), ["default", "opus", "old"]);
  assert.equal(offeredByAll(took.offers, "other"), null);
  // A real change is told once, not again by the second account
  took = takeOffer(takeOffer({}, "/work", offer(1, v5)).offers, "/private", offer(1, v5));
  took = takeOffer(took.offers, "/work", offer(4, v6));
  assert.deepEqual(took.changes.renamed, [{ id: "opus", from: "Opus 5.5", to: "Opus 5.6" }]);
  took = takeOffer(took.offers, "/private", offer(5, v6));
  assert.equal(took.changes, null);
});

test("splits models by favourites and groups variants for settings", () => {
  const m = (id, label, extra = {}) => ({ id, label, more: false, ...extra });
  const list = [
    m("a-low", "Alpha (Low)"),
    m("a-high", "Alpha (High)"),
    m("b", "Beta"),
    m("old", "Legacy", { more: true }),
  ];
  // Without favourites: tool's `more` flag decides
  const plain = splitModels(list, [], null);
  assert.deepEqual(plain.primary.map((x) => x.id), ["a-low", "a-high", "b"]);
  assert.deepEqual(plain.more.map((x) => x.id), ["old"]);
  // With favourites: pinned + active model come first, rest under More
  const fav = splitModels(list, ["a-high"], "b");
  assert.deepEqual(fav.primary.map((x) => x.id), ["a-high", "b"]);
  assert.deepEqual(fav.more.map((x) => x.id), ["a-low", "old"]);
  // Grouping by base name keeps variants together and flat models separate
  const grouped = groupModelChoices(list);
  assert.equal(grouped[0].base, "Alpha");
  assert.deepEqual(grouped[0].items.map((i) => i.short), ["Low", "High"]);
  assert.equal(grouped[1].base, null);
  assert.deepEqual(grouped[1].items.map((i) => i.short), ["Beta", "Legacy"]);
});

test("a started session that runs and reported is not starting, even after the clock was set back", () => {
  const started = { id: "holder", since: 5000 };
  const card = { id: "bound", last: 100, status: "working", alive: true, capabilities: { liveStatus: true }, place: { launched: "holder" } };
  assert.equal(silent(started, []), true);
  assert.equal(silent(started, [card]), false);
  // Ended and continued: silent until the new process reports
  assert.equal(silent(started, [{ ...card, status: "ended", alive: false }]), true);
  assert.equal(silent(started, [{ ...card, status: "ended", alive: false, last: 5001 }]), false);
  // Another session says nothing about it
  assert.equal(silent(started, [{ ...card, place: null }]), true);
});
