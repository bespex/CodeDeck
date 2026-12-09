// The tools' accounts with the names and colours the user gave them (step 3.2), shared by every
// component: the overview, the project's menu, the sessions, the settings.

import { useEffect } from "react";
import { accountsList, onAccountsChanged, type Account } from "./backend";
import { store } from "./store";

/** `null` until read the first time. */
const shared = store<Account[] | null>(null);
const reload = () => void accountsList().then(shared.set).catch(() => {});
const NONE: Account[] = [];

let watching = false;

export function useAccounts(): Account[] {
  const accounts = shared.use();
  useEffect(() => {
    if (!shared.get()) reload();
    if (!watching) {
      watching = true;
      onAccountsChanged(reload);
    }
  }, []);
  return accounts ?? NONE;
}

/** An account's folder name without the leading dot, for one CodeDeck has not listed. */
const folderName = (dir: string) => dir.replace(/\/+$/, "").split("/").pop()!.replace(/^\./, "");

/** Name and colour of the account a folder belongs to; the folder's name and grey when unknown. */
export function accountLook(accounts: Account[], dir: string): { name: string; color: string; mark: Account["mark"] } {
  const a = accounts.find((x) => x.dir === dir);
  return a ? { name: a.name, color: a.color, mark: a.mark } : { name: folderName(dir), color: "#6b7178", mark: null };
}
