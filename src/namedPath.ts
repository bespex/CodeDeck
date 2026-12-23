// Going to a file the text of a session names. It names them as it likes: in full, from a subfolder,
// by the bare name, outside the project, or not a file at all. The backend finds out which one is meant
// (`fileops::named`); then the file list shows it, or the file manager if it lies outside.
import { useEffect } from "react";
import { FileText } from "lucide-react";
import { openFile, pathNamed, showNamedOutside } from "./backend";
import { revealInTree } from "./fileView";
import { t } from "./i18n";
import { useContextMenu, type MenuItem } from "./components/ContextMenu";

type Spot = React.MouseEvent;

/** What the choice between several files is shown with; the conversation puts it up (`usePathChoice`). */
let choose: ((at: Spot, title: string, items: MenuItem[]) => void) | null = null;

/** Shows the file; with `open` (a double click, as in the file list) opens it in its viewer, at `line`.
 *  A failure is left to `Failures`, which says it at the bottom of the window. */
export async function goToPath(name: string, at: Spot, how: { open?: boolean; line?: number } = {}): Promise<void> {
  const { inside, outside } = await pathNamed(name);
  const go = (path: string) => (how.open ? openFile(path, "view", how.line) : revealInTree(path));
  if (inside.length === 1) return void (await go(inside[0]));
  if (inside.length > 1) {
    return choose?.(
      at,
      t("Several files are called {name}", { name }),
      inside.map((path) => ({ icon: FileText, label: path, run: () => void go(path) })),
    );
  }
  if (outside === null) throw new Error(t("{name} is neither in this project nor elsewhere on this computer", { name }));
  // The double click's first click already showed it
  if (!how.open) await showNamedOutside(outside);
}

/** The menu for a name that fits several files. */
export function usePathChoice() {
  const { open, element } = useContextMenu();
  useEffect(() => {
    choose = open;
    return () => void (choose === open && (choose = null));
  });
  return element;
}
