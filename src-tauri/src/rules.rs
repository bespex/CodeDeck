//! The rules every session gets when it starts (docs/KONZEPT.md 4.5): few, short, fixed, and
//! shown word for word in the Next prompt view, so the assistant gets nothing the user cannot see.
//! They live here, in one place, for both the hook that gives them and the view that shows them.
//! Always on (D17); how they reach a session is the adapter's business ([`crate::harness`]).

/// Exactly the text a session gets. Each rule points only to something the user can see in CodeDeck:
/// the scratch folder rule came with the Workbench view (step 2.1), the prompts rule with prepared
/// prompts (user, 2026-11-23: a prompt for another project, laid there, showed in its window), the
/// rule to delete throwaway files with the expiry of scratch files (U8.5, user 2026-11-27).
pub const START_RULES: &str = "\
Rules from CodeDeck, the app the user watches this project with. They are always the same and the user sees them there:
- Put drafts, mock-ups, throwaway scripts and test data into .scratch/ in this project, not into /tmp or your home folder. Git ignores that folder; the user sees it in CodeDeck. Delete throwaway scripts and test data there once you no longer need them; keep what the user should look at.
- When you publish a page somewhere else (a shared document, an artifact, a gist, a paste), say so in your answer and give its link.
- When you write a prompt for a later session, in this project or another one, save it as a Markdown file in .scratch/prompts/ of that project, named after what it asks for. The user finds it in CodeDeck under Next prompt.";

/// The role a session can be started in (docs/ARBEITSMODI.md 3): its name in CodeDeck and the
/// brief it gets with the start rules. A request, not a guarantee: the start itself (only reading)
/// is what holds.
pub const REVIEWER: &str = "reviewer";

/// What a session started in `role` gets after the start rules; `None` for a role CodeDeck does
/// not know.
pub fn role_rules(role: &str) -> Option<&'static str> {
    (role == REVIEWER).then_some(REVIEWER_RULES)
}

/// The reviewer's brief. What to look at and how closely is the user's, in the first prompt; the
/// brief says how to work and how to answer, so that CodeDeck can read the findings (`[must]`,
/// `path:line`) and put them into the diff as line comments.
pub const REVIEWER_RULES: &str = "\
You were started by CodeDeck as the reviewer of another session's work. Your role:
- Change nothing: do not write, move or delete files, and run no command that changes the project or its Git state. Reading files, searching and running tests or checks that change nothing are fine.
- Your first prompt names a file with the review request: what the user wants checked and what to look at, in their words, then the changes (as the git commands that show them) and what the other session said at the end. The user's words come first; check against the purpose they state and against the project's plan (ROADMAP.md, TODO.md), if there is one.
- Read the changed code in its context (the whole files, their callers and tests), not only the diff.
- Answer in the language of the user's words in the review request, in three parts with these headings (translated into that language):
  ## Checked: what you looked at and found sound, in a few lines.
  ## Findings: the most important first, each starting on a line of its own with its weight: `[must]` (blocks the work), `[should]` or `[could]`. Give it a place only where there is one: `path:line`, a file `path`, or a section `path#heading`, then ` – ` and what is wrong and why. Findings about the whole (architecture, readability, the approach) are welcome and go without a place. Weigh: at most about ten findings in full; one problem that recurs is one finding (say where, e.g. \"the same in 14 places, among them …\"); small things only counted and named in one line. No findings: say so.
  ## Verdict: one sentence: is the work ready, or what must happen first.";
