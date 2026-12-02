/**
 * Purpose: which wins this browser has already shown, so the win notification comes once: a flag per campaign (or per pot AND
 *          opening: `<pot>:<opening>`) and wallet in localStorage (`brot-win-seen:<id>:<wallet>`), set when the Victory Screen
 *          opens or the notification is closed, and a set for this page's life so a poll does not raise it twice. The flag holds
 *          the time it was set and is pruned after `SEEN_DAYS` days: a win older than the wallet's newest 20 transactions can no
 *          longer be announced, so an older flag guards nothing (Sprint 51's fix round, privacy L1); a flag written before
 *          (`"1"`) starts its days at the first prune. Storage may be off (a private window): every read and write is guarded,
 *          and then the notification comes once per visit. The site-wide notification and the campaign page's share both, so a
 *          win is announced once; and a page showing that win's box opens it in place when the site-wide one is clicked there
 *          (`seeHere`).
 * Version: 0.3.1 (Sprint 54: the prune also runs at the start of a look; 0.3.0, the flag's lifetime is bounded; 0.2.0, the site-wide notification; 0.1.0, the first screen)
 * Sprint:  outside the roadmap (the Victory Screen, Brioche card #100); 51; 54
 */
const PREFIX = "brot-win-seen:";
const key = (campaign: string, wallet: string) => `${PREFIX}${campaign}:${wallet}`;
const raised = new Set<string>();

/** How long a flag lives in the browser: a win this old can no longer be found by the notification's look. */
export const SEEN_DAYS = 90;
const DAY_MS = 86_400_000;

/** The event a win's box listens to on its page (its detail: the campaign's address). */
export const SEE_WIN = "brot:see-win";

/** Opens the win's screen on this page when a box for it is shown here (it cancels the event); false otherwise. */
export function seeHere(campaign: string): boolean {
  return !window.dispatchEvent(new CustomEvent(SEE_WIN, { detail: campaign, cancelable: true }));
}

/**
 * Removes the flags older than `SEEN_DAYS` and dates the undated ones (`"1"`): once per page load, on the first read or write.
 * Exported so a test can run it at a chosen time.
 */
export function pruneSeen(now = Date.now()): void {
  try {
    const store = window.localStorage;
    for (let i = store.length - 1; i >= 0; i--) {
      const k = store.key(i);
      if (!k || !k.startsWith(PREFIX)) continue;
      const at = Number(store.getItem(k));
      if (!Number.isFinite(at) || at < 1e9) store.setItem(k, String(now));
      else if (now - at > SEEN_DAYS * DAY_MS) store.removeItem(k);
    }
  } catch {
    // Storage off: nothing to prune.
  }
}
let pruned = false;
const pruneOnce = () => {
  if (pruned) return;
  pruned = true;
  pruneSeen();
};

/**
 * The wallet's look begins (`findWins`, `findPotWins`): the old flags go now, once per page load, whether or not the look finds a win to
 * ask `wasSeen` about, so a flag older than `SEEN_DAYS` is gone even for a wallet with no paid campaign (Sprint 54, privacy L1).
 */
export const pruneAtLookStart = (): void => pruneOnce();
/** For a test: the next prune runs again, as on a new page load. */
export const forgetPruned = (): void => {
  pruned = false;
};

export function wasSeen(campaign: string, wallet: string): boolean {
  pruneOnce();
  try {
    return window.localStorage.getItem(key(campaign, wallet)) !== null;
  } catch {
    return false;
  }
}

export function markSeen(campaign: string, wallet: string): void {
  pruneOnce();
  raised.add(key(campaign, wallet));
  try {
    window.localStorage.setItem(key(campaign, wallet), String(Date.now()));
  } catch {
    // Storage off: the set above still holds it for this visit.
  }
}

/** True the first time a win is raised in this visit, and only if it was never seen. */
export function shouldRaise(campaign: string, wallet: string): boolean {
  const k = key(campaign, wallet);
  if (raised.has(k) || wasSeen(campaign, wallet)) return false;
  raised.add(k);
  return true;
}
