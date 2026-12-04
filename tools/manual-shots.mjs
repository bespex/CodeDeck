// Pictures for the manual on the website (bespex.github.io, /codedeck/manual/<lang>/), taken from the
// browser preview with its sample data and the interface in the manual's language, so they can be
// made again after the interface changed.
//
//   setsid npx vite --port 5391 --strictPort >/dev/null 2>&1 &
//   node tools/manual-shots.mjs [--lang=de|en] [site-repo] [chapter...]
//
// --lang defaults to de; site-repo defaults to ../bespex.github.io; without chapters every chapter is
// taken. Each picture lands as WebP in <site-repo>/public/codedeck/manual/<lang>/<chapter>-<name>.webp,
// under the same name in both languages. Needs cwebp and ImageMagick (convert).

import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const args = process.argv.slice(2);
const lang = args.find((a) => a.startsWith("--lang="))?.slice(7) ?? "de";
if (lang !== "de" && lang !== "en") throw new Error(`--lang=${lang}: de or en`);
const [site = resolve(import.meta.dirname, "../../bespex.github.io"), ...only] = args.filter((a) => !a.startsWith("--"));
const base = "http://localhost:5391/";
/** The interface text in the manual's language: German or English, as the interface shows it. */
const L = (de, en) => (lang === "de" ? de : en);
// The manual's language, no tour and no welcome on top of what is to be seen. Everything else the
// preview remembered goes first (folded sections, the open tab), so each picture starts the same.
const settings = (welcome) => `eval:(localStorage.clear(),localStorage.setItem("codedeck.mockSettings",JSON.stringify({language:"${lang}",windowHelp:false${welcome ? "" : ",welcome:false"}})),location.reload(),1)`;
const german = settings(false);
// The welcome window shows nothing while the welcome is switched off
const welcomeOn = settings(true);

// The project window as wide as a usual screen: project bar, sessions, files, deck (nothing folds)
const wide = [german, "wait:3000", "size:1800x1000", "wait:800"];
/** The same, taller: what lies further down in the deck without scrolling. */
const tall = (height) => [german, "wait:3000", `size:1800x${height}`, "wait:800"];

/** A step clicking the first element of `selector` whose text includes `text` (in the page's language). */
const clickText = (selector, text) => `eval:(() => { const e = [...document.querySelectorAll(${JSON.stringify(selector)})].find((e) => e.textContent.includes(${JSON.stringify(text)})); e?.click(); return !!e; })()`;
/** A right click at a place of the window, as the mouse would do it. */
const rightClick = (x, y) => `eval:(() => { const el = document.elementFromPoint(${x}, ${y}); el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: ${x}, clientY: ${y}, button: 2 })); return 1; })()`;
/** A tab of the deck. */
const tab = (de, en) => clickText("[role=tab]", L(de, en));
/** The file rate_limit.rs chosen: its row in the group "Pinned" shows it in the tree. */
const pickFile = `eval:[...document.querySelectorAll("button,span,div")].find((e) => e.textContent.trim() === "rate_limit.rs" && e.getBoundingClientRect().x > 500 && e.getBoundingClientRect().x < 700)?.click()`;
/** The diff of src/routes/orders.rs opened in the first group of Changes (without Dirq it shows in CodeDeck). */
const openDiff = `eval:[...document.querySelectorAll("button,span")].find((e) => e.textContent.trim() === "src/routes/orders.rs" && e.getBoundingClientRect().x > 900)?.click()`;
/** "Earlier states" under the remote of the first repository, opened. */
const earlier = clickText("button", L("Frühere Stände", "Earlier states"));

/** Per chapter: name of the picture → url, the steps of tools/shot.mjs before the one snap, and
 *  optionally a crop (ImageMagick geometry, e.g. "760x520+370+190") for showing one area only and
 *  marks: numbered circles [x, y, label] at places of the uncropped picture, which the text explains;
 *  or parts: several crops of the same picture, side by side on the column's colour.
 *  Columns of the wide window: project bar 0–63, sessions 64–513, files 514–909, deck 910–1800. */
const chapters = {
  einleitung: {
    // The whole window: the overview shows every part
    projektfenster: { url: base, steps: wide },
  },
  vorbereitung: {
    willkommen: { url: `${base}?view=welcome`, steps: [welcomeOn, "wait:2500", "size:720x820"] },
    "deine-projekte": { url: `${base}?view=welcome`, steps: [welcomeOn, "wait:2500", "size:720x820", `text:${L("Erzähl mir mehr", "Tell me more")}`, "wait:800"] },
    "coding-agents": { url: `${base}?view=settings&section=tools&tool=claude`, steps: [welcomeOn, "wait:2500", "size:1000x600"] },
    "leere-liste": { url: `${base}?view=overview&projects=none`, steps: [german, "wait:2500", "size:1100x700"], crop: "800x400+0+0" },
    // The start page with projects, "Add" opened
    startseite: { url: `${base}?view=overview`, steps: [german, "wait:2500", "size:1300x720", `text:${L("Hinzufügen", "Add")}`, "wait:600"] },
    // A project without a repository offers git init in the middle of Changes
    "git-init": { url: `${base}?git=none`, steps: wide, crop: "560x260+1120+420" },
  },
  projektfenster: {
    // 1 project bar, 2 sessions, 3 files, 4 "Next up", 5 the deck's tabs
    bereiche: { url: base, steps: wide, marks: [[32, 420, "1"], [290, 860, "2"], [710, 600, "3"], [1500, 61, "4"], [1360, 21, "5"]] },
    menue: { url: base, steps: [...wide, `click:[title="${L("CodeDeck-Menü", "CodeDeck menu")}"]`, "wait:600"], crop: "290x450+0+0" },
    schnelleinstellungen: { url: base, steps: [...wide, `click:[title="${L("Schnelleinstellungen", "Quick settings")}"]`, "wait:600"], crop: "330x260+0+740" },
    // A right click on a free place of the project bar: every project
    auswahl: { url: base, steps: [...wide, rightClick(30, 600), "wait:600"], crop: "360x340+0+590" },
    // The logo opens the project management over the window
    verwaltung: { url: base, steps: [...wide, `click:[aria-label="${L("Projekte verwalten …", "Manage projects…")}"]`, "wait:1000"], crop: "1090x730+355+135" },
  },
  "session-starten": {
    spalte: { url: base, steps: wide, crop: "450x1000+63+0" },
    // The arrow beside "New session": account, first prompt, only reading
    "neue-session": { url: base, steps: [...wide, `click:[title="${L("Konto, ersten Prompt und „nur lesend“ wählen", "Choose the account, a first prompt, only reading")}"]`, "wait:600"], crop: "450x410+63+40" },
    // Three cards side by side: working, asking, done
    zustaende: { url: base, steps: wide, parts: ["434x105+72+112", "434x131+72+228", "434x162+72+362"] },
    // The first card with its tools shown (as on hover) and its menu open (as on a right click)
    werkzeuge: {
      url: base,
      steps: [
        ...wide,
        `eval:(() => { const card = document.querySelector("li.group\\\\/session"); const tools = [...card.querySelectorAll("span.hidden")].find((s) => s.className.includes("group-hover/session:flex")); tools.style.display = "flex"; const r = tools.getBoundingClientRect(); card.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left - 120, clientY: r.bottom + 30, button: 2 })); return 1; })()`,
        "wait:500",
      ],
      crop: "450x300+63+90",
    },
    // A right click on the sign of a session: colour and short name
    zeichen: { url: base, steps: [...wide, rightClick(97, 140), "wait:600"], crop: "450x200+63+100" },
    // Prompts ready to start, opened
    bereit: { url: base, steps: [...wide, `text:${L("Bereit zum Start", "Ready to start")}`, "wait:600"], crop: "450x350+63+650" },
  },
  dateien: {
    baum: { url: base, steps: wide, crop: "396x470+514+0" },
    // The funnel beside the search open
    filter: { url: base, steps: [...wide, `click:button[aria-label="${L("Filter", "Filter")}"]`, "wait:600"], crop: "396x290+514+710" },
    // A file chosen: its file card below the tree
    steckbrief: { url: base, steps: [...wide, pickFile, "wait:800"], crop: "396x480+514+520" },
    // Its menu on a right click
    menue: { url: base, steps: [...wide, pickFile, "wait:800", rightClick(630, 347), "wait:600"], crop: "520x500+514+330" },
    // The git actions of the branch in the toolbar (Ctrl+G)
    git: { url: base, steps: [...wide, 'eval:(window.dispatchEvent(new KeyboardEvent("keydown",{key:"g",ctrlKey:true})),1)', "wait:800"], crop: "500x380+410+40" },
  },
  aenderungen: {
    // The way of the first repository: not committed (by session), committed not pushed, remote
    weg: { url: base, steps: wide, crop: "890x920+910+80" },
    // "Commit …" opened: the message
    commit: { url: base, steps: [...wide, `text:${L("Commit …", "Commit…")}`, "wait:600"], crop: "890x150+910+90" },
    // Without Dirq: with it, a diff is read there and not shown in CodeDeck
    diff: {
      url: `${base}?platform=nodirq`,
      steps: [
        ...wide,
        openDiff,
        "wait:1200",
        `eval:(() => { const b = [...document.querySelectorAll("button[aria-label]")].filter((b) => ${L("/Zeile \\d+ für die KI kommentieren/", "/Comment line \\d+ for the AI/")}.test(b.getAttribute("aria-label"))); b[5]?.click(); return b.length; })()`,
        "wait:600",
        `type:${L("Hier bitte auch den Fall ohne Client-ID abdecken.", "Please cover the case without a client ID here too.")}`,
        "wait:300",
      ],
      crop: "890x380+910+160",
    },
    // "Look at this" of the first session, opened
    schau: { url: base, steps: [...wide, `eval:document.querySelector('button[title^="${L("Schau dir das an:", "Look at this:")}"]')?.click()`, "wait:800"], crop: "890x490+910+160" },
    // Earlier states of the first repository, in a taller window
    frueher: { url: base, steps: [...tall(1500), earlier, "wait:800"], crop: "890x440+910+840" },
    // A snapshot opened from the folded run, and "Go back to here …" asked
    snapshot: {
      url: base,
      steps: [
        ...tall(1500),
        earlier,
        "wait:800",
        `eval:[...document.querySelectorAll("button,[role=button]")].find((e) => /\\d+ Snapshots,/.test(e.textContent))?.click()`,
        "wait:600",
        `eval:[...document.querySelectorAll("[role=button][aria-expanded]")].find((e) => e.textContent.includes("${L("Vor:", "Before:")}"))?.click()`,
        "wait:1000",
        clickText("button", L("Auf diesen Stand", "Go back to here")),
        "wait:500",
      ],
      crop: "890x420+910+930",
    },
  },
  werkbank: {
    plan: { url: base, steps: [...wide, tab("Werkbank", "Workbench"), "wait:1000"], crop: "890x290+910+90" },
    entwuerfe: { url: base, steps: [...wide, tab("Werkbank", "Workbench"), "wait:1000"], crop: "890x530+910+395" },
    // The foot of the drafts: handovers and reviews, loose files, outside the project
    fusszeile: { url: base, steps: [...tall(2000), tab("Werkbank", "Workbench"), "wait:1200"], crop: "890x210+910+1160" },
  },
  "zweite-meinung": {
    // The dialog from "Second opinion" on a card whose turn is done
    dialog: { url: base, steps: [...wide, clickText("button", L("Zweite Meinung", "Second opinion")), "wait:1000"], crop: "560x360+620+325" },
    // The reviewer's card with its findings, and the dialog they open
    karte: { url: `${base}?review`, steps: wide, crop: "450x170+63+360" },
    befunde: {
      url: `${base}?review`,
      steps: [...wide, `eval:[...document.querySelectorAll("button")].find((e) => /${L("Befund", "finding")}/.test(e.textContent) && e.getBoundingClientRect().x < 520)?.click()`, "wait:1000"],
      crop: "730x660+535+170",
    },
  },
  aktivitaet: {
    verbrauch: { url: base, steps: [...wide, tab("Aktivität", "Activity"), "wait:1200"], crop: "890x400+910+80" },
    anfragen: { url: base, steps: [...wide, tab("Aktivität", "Activity"), "wait:1200"], crop: "890x500+910+495" },
    arbeit: { url: base, steps: [...tall(1500), tab("Aktivität", "Activity"), "wait:1200"], crop: "890x250+910+1020" },
    glocke: { url: base, steps: [...wide, `click:[title="${L("Hinweise und Tipps", "Notices and tips")}"]`, "wait:800"], crop: "380x1000+1420+0" },
  },
};

/** Chromium processes of earlier pictures: tools/shot.mjs stops its wrapper and removes the
 *  profile, but the browser itself may stay and keep the debugging port, so the next picture would
 *  open in it. Whatever runs with a profile that is gone is left over and stopped here. */
function stopLeftovers() {
  let list = "";
  try {
    list = execFileSync("ps", ["-eo", "pid=,args="], { encoding: "utf8" });
  } catch {
    return;
  }
  for (const line of list.split("\n")) {
    const m = line.match(/^\s*(\d+)\s.*chromium.*--user-data-dir=(\S*codedeck-shot-\S+)/);
    if (m && !existsSync(m[2])) {
      try {
        process.kill(Number(m[1]));
      } catch {}
    }
  }
}

/** ImageMagick arguments for one numbered circle in the brand's orange. */
function mark([x, y, label]) {
  return [
    "-fill", "#f26500", "-stroke", "white", "-strokewidth", "3", "-draw", `circle ${x},${y} ${x + 20},${y}`,
    "-fill", "white", "-stroke", "none", "-font", "DejaVu-Sans-Bold", "-pointsize", "24", "-gravity", "NorthWest",
    "-annotate", `+${x - 8}+${y - 15}`, label,
  ];
}

const out = join(site, `public/codedeck/manual/${lang}`);
execFileSync("mkdir", ["-p", out]);
const work = mkdtempSync(join(tmpdir(), "codedeck-manual-"));
try {
  for (const [chapter, shots] of Object.entries(chapters)) {
    if (only.length && !only.includes(chapter)) continue;
    for (const [name, { url, steps, crop, marks, parts }] of Object.entries(shots)) {
      const prefix = join(work, `${chapter}-${name}`);
      stopLeftovers();
      execFileSync("node", [join(import.meta.dirname, "shot.mjs"), url, prefix, ...steps, "snap:x"], { stdio: "inherit" });
      if (marks) execFileSync("convert", [`${prefix}-x.png`, ...marks.flatMap(mark), `${prefix}-x.png`]);
      if (crop) execFileSync("convert", [`${prefix}-x.png`, "-crop", crop, "+repage", `${prefix}-x.png`]);
      if (parts) {
        const gap = ["(", "-size", "16x1", "xc:rgb(36,39,44)", ")"];
        const pieces = parts.flatMap((p, i) => [...(i ? gap : []), "(", `${prefix}-x.png`, "-crop", p, "+repage", ")"]);
        // Gravity only for joining: set before the crops it would move them
        execFileSync("convert", ["-background", "rgb(36,39,44)", ...pieces, "-gravity", "North", "+append", "-bordercolor", "rgb(36,39,44)", "-border", "12", `${prefix}-x.png`]);
      }
      const target = join(out, `${chapter}-${name}.webp`);
      execFileSync("cwebp", ["-quiet", "-q", "86", `${prefix}-x.png`, "-o", target]);
      console.log(target);
    }
  }
} finally {
  rmSync(work, { recursive: true, force: true });
  stopLeftovers();
}
