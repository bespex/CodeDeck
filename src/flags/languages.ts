// Language packs: what CodeDeck looks for in the added lines of one programming language. Data
// only; `rules/lines.ts` applies them. A new language is one entry in LANGUAGES (and a case in
// tools/flags-test.mjs). Markdown is not here: prose has rules of its own (`rules/prose.ts`).

import type { FileContext, LanguagePack, LinePattern } from "./types.ts";

/** Printing is a leftover only in the program itself, not in its tests or tools */
const notInTestsOrTools = (f: FileContext) => f.isTest || f.printsOnPurpose;

/** `// code;` but not `///` docs or `//!` */
const SLASH_COMMENTED_CODE = /^\s*\/\/(?![/!])\s?.*([;{}]|\)\s*)$/;
/** A to-do in a comment of the C family */
const SLASH_TODO = /(\/\/|\/\*|^\s*\*)\s*(TODO|FIXME|HACK|XXX)\b(?![.\w-])/;

const JVM: LinePattern[] = [
  { kind: "test-off", pattern: /@(Disabled|Ignore)\b|\bassume(True|That)?\(\s*false/ },
  { kind: "debug", pattern: /\bSystem\.(out|err)\.print|\.printStackTrace\(\s*\)/, skip: notInTestsOrTools },
];

export const LANGUAGES: LanguagePack[] = [
  {
    id: "rust",
    name: "Rust",
    extensions: ["rs"],
    added: [
      { kind: "test-off", pattern: /#\[ignore\b/ },
      // `println!` is left alone: command line programs print on purpose
      { kind: "debug", pattern: /\bdbg!\(/, skip: notInTestsOrTools },
      { kind: "placeholder", pattern: /\b(todo|unimplemented)!\(/ },
      { kind: "suppress", pattern: /#!?\[allow\(/ },
    ],
    testCase: /#\[(\w+::)?test\]/,
    commentedCode: SLASH_COMMENTED_CODE,
    todo: SLASH_TODO,
  },
  {
    id: "js",
    name: "JavaScript/TypeScript",
    extensions: ["js", "jsx", "ts", "tsx", "mjs", "cjs", "mts", "cts", "vue", "svelte"],
    added: [
      { kind: "test-off", pattern: /\b(it|test|describe|context)\.(skip|todo)\b|\bx(it|test|describe)\(/ },
      { kind: "test-only", pattern: /\b(it|test|describe)\.only\b|\bf(it|describe)\(/ },
      { kind: "check-off", pattern: /@ts-(ignore|nocheck|expect-error)|eslint-disable/ },
      { kind: "debug", pattern: /\bconsole\.(log|debug|trace|dir)\(|\bdebugger\b/, skip: notInTestsOrTools },
    ],
    testCase: /\b(it|test)\(\s*["'`]/,
    commentedCode: SLASH_COMMENTED_CODE,
    todo: SLASH_TODO,
  },
  {
    id: "java",
    name: "Java",
    extensions: ["java"],
    added: [...JVM, { kind: "suppress", pattern: /@SuppressWarnings\b/ }],
    testCase: /@(Test|ParameterizedTest)\b/,
    commentedCode: SLASH_COMMENTED_CODE,
    todo: SLASH_TODO,
  },
  {
    id: "kotlin",
    name: "Kotlin",
    extensions: ["kt", "kts"],
    added: [
      ...JVM,
      // Scripts and small tools print on purpose; in an app's main code it is a leftover
      { kind: "debug", pattern: /\bprintln\(/, skip: (f) => notInTestsOrTools(f) || !f.path.includes("/main/") },
      { kind: "suppress", pattern: /@Suppress(Warnings)?\b/ },
    ],
    testCase: /@(Test|ParameterizedTest)\b/,
    commentedCode: SLASH_COMMENTED_CODE,
    todo: SLASH_TODO,
  },
];

const BY_EXTENSION = new Map(LANGUAGES.flatMap((l) => l.extensions.map((e) => [e, l] as const)));
export const languageOf = (ext: string) => BY_EXTENSION.get(ext);

/** Code without a pack yet: named in "what is checked", so silence is not mistaken for "fine". */
export const CODE_WITHOUT_RULES = new Set("py go sh bash zsh rb php cs c cc cpp h hpp swift scala dart lua ex exs hs clj sql pl r".split(" "));

/** Prose: Markdown rules (`rules/prose.ts`); in the others only figures are compared. */
export const MARKDOWN = new Set(["md", "mdx", "markdown"]);
export const PROSE = new Set([...MARKDOWN, "txt", "rst", "adoc"]);
