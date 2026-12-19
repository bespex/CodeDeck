//! The rules every session gets when it starts (docs/KONZEPT.md 4.5): few, short, fixed, and
//! shown word for word in the settings (Coding agents), so the assistant gets nothing the user
//! cannot see. They live here, in one place, for both the hook that gives them and the page that
//! shows them. Always on (D17); a rule that points to a program comes only while that program is
//! installed, so they are put together when a session starts ([`start_rules`]). How they reach a
//! session is the adapter's business ([`crate::harness`]).

/// Exactly the text a session gets. Each rule points only to something the user can see in CodeDeck:
/// the scratch folder rule came with the Workbench view (step 2.1), drafts as folders with their
/// entries on top with the slimmed Workbench (D29, 2026-12-03), the prompts rule with prepared
/// prompts (user, 2026-11-23), the rule to delete throwaway files with the expiry of scratch files
/// (U8.5), and deleting done @ai comments with D33 (as decided for Marq in Qiew).
pub const BASE_RULES: &str = "\
Rules from CodeDeck, the app the user watches this project with. They are always the same and the user sees them there:
- Put drafts, mock-ups, throwaway scripts and test data into .scratch/ in this project, not into /tmp or your home folder. Git ignores that folder; the user sees it in CodeDeck. Give each draft a folder of its own (.scratch/<name>/): the files the user should open sit at its top (index.html or the main document first, variants beside it), everything else goes into subfolders. When you go on with a draft, change it in its folder instead of making a new one; a new folder only for something new. Delete throwaway scripts and test data once you no longer need them; keep what the user should look at.
- A comment that starts with @ai in a file is an instruction from the user. Once you have done what it asks, delete the comment.
- When you publish a page somewhere else (a shared document, an artifact, a gist, a paste), say so in your answer and give its link.
- When you write a prompt for a later session, in this project or another one, save it as a Markdown file in .scratch/prompts/ of that project, named after what it asks for. The user finds it there in CodeDeck.";

/// Only while Shoqe (Qiew's presentation viewer) is installed: the user can then play what the
/// session writes, and CodeDeck opens it there (`apps.rs`). A format the user names wins.
pub const SHOQE_RULE: &str = "\
- When the user asks for a presentation (slides, a deck, a talk) and names no format, write it for Shoqe, the presentation viewer of Qiew: one Markdown file `<topic>.shoqe.md` in the syntax of Marp, slides separated by a line `---` with an empty line before it. Run `shoqe --format` once for the details.";

/// The rules as a session gets them, with the rules for the programs that are installed.
pub fn compose(shoqe: bool) -> String {
    let mut rules = BASE_RULES.to_string();
    if shoqe {
        rules.push('\n');
        rules.push_str(SHOQE_RULE);
    }
    rules
}

/// What a session starting now gets; asked at each start, so a viewer installed later counts.
pub fn start_rules() -> String {
    compose(shoqe_installed())
}

/// Whether the rule for presentations applies on this computer.
pub fn shoqe_installed() -> bool {
    crate::apps::presentation_viewer().is_some()
}

/// The role a session can be started in (docs/ARBEITSMODI.md 3): its name in CodeDeck and the
/// brief it gets with the start rules. A request, not a guarantee: the start itself (only reading)
/// is what holds.
pub const REVIEWER: &str = "reviewer";

/// What a session started in `role` gets after the start rules; `None` for a role CodeDeck does
/// not know.
pub fn role_rules(role: &str) -> Option<&'static str> {
    match role {
        REVIEWER => Some(REVIEWER_RULES),
        _ => None,
    }
}

/// The reviewer's brief. What to look at and how closely is the user's, in the first prompt; the
/// brief says how to work and how to answer, so that CodeDeck can read the findings (`[must]`,
/// `path:line`) and put them into the diff as line comments.
pub const REVIEWER_RULES: &str = "\
You were started by CodeDeck as the reviewer of another session's work. Your role:
- Change nothing: do not write, move or delete files, and run no command that changes the project or its Git state. Reading files, searching and running tests or checks that change nothing are fine.
- Your first prompt is the review request (its first line names the file it is kept in): what the user wants checked and what to look at, in their words, then the changes (as the git commands that show them) and what the other session said at the end. The user's words come first; check against the purpose they state and against the project's plan (ROADMAP.md, TODO.md), if there is one.
- When the request says what to review with regard to (e.g. the interface, the architecture), review only that; anything else at most in one line at the end.
- Read the changed code in its context (the whole files, their callers and tests), not only the diff.
- Answer in the language the review request names as the user's, else in that of the user's words in it, in three parts with these headings (translated into that language):
  ## Checked: what you looked at and found sound, in a few lines.
  ## Findings: the most important first, each starting on a line of its own with its weight: `[must]` (blocks the work), `[should]` or `[could]`. Give it a place only where there is one: `path:line`, a file `path`, or a section `path#heading`, then ` – ` and what is wrong and why. Findings about the whole (architecture, readability, the approach) are welcome and go without a place. Weigh: at most about ten findings in full; one problem that recurs is one finding (say where, e.g. \"the same in 14 places, among them …\"); small things only counted and named in one line. No findings: say so.
  ## Verdict: one sentence: is the work ready, or what must happen first.";

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_presentation_rule_comes_only_with_shoqe() {
        assert_eq!(compose(false), BASE_RULES);
        let with = compose(true);
        assert!(with.starts_with(BASE_RULES) && with.ends_with(SHOQE_RULE));
        // One rule per line, as the settings lay them out
        assert_eq!(with.lines().filter(|l| l.starts_with("- ")).count(), BASE_RULES.lines().filter(|l| l.starts_with("- ")).count() + 1);
        assert!(!SHOQE_RULE.contains('\n'));
    }
}
