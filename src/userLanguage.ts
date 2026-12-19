// What CodeDeck asks a session in the user's name is English (the AI reads it, it is not translated). Without a
// word on it the session answers in English from there on (user, 2026-12-19): so each such request names the
// user's language. The windows and the web view pass the language they speak.

const NAMES: Record<string, string> = { de: "German" };

/** Files and commit messages follow the project, not the user's language. */
const FILES = "Files and commit messages stay in the language the project uses for them.";

/** The request with the user's language named at its end. An English interface says little about what the user
 *  writes in (there is none in French): then the session keeps to the language of the conversation. */
export function inLanguage(lang: string, ask: string): string {
  const name = NAMES[lang];
  const how = name ? `My language is ${name}: answer in ${name}, now and from here on.` : "Answer in the language I have been writing in.";
  return `${ask}\n\n${how} ${FILES}`;
}
