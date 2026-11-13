/**
 * Purpose: which wins this browser has already shown, so the win notification comes once: a flag per campaign and
 *          wallet in localStorage (`brot-win-seen:<campaign>:<wallet>`), set when the Victory Screen opens or the
 *          notification is closed, and a set for this page's life so a poll does not raise it twice. Storage may be
 *          off (a private window): every read and write is guarded, and then the notification comes once per visit.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (the Victory Screen, Brioche card #100)
 */
const key = (campaign: string, wallet: string) => `brot-win-seen:${campaign}:${wallet}`;
const raised = new Set<string>();

export function wasSeen(campaign: string, wallet: string): boolean {
  try {
    return window.localStorage.getItem(key(campaign, wallet)) === "1";
  } catch {
    return false;
  }
}

export function markSeen(campaign: string, wallet: string): void {
  raised.add(key(campaign, wallet));
  try {
    window.localStorage.setItem(key(campaign, wallet), "1");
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
