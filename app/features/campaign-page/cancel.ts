/**
 * Purpose: whether the connected wallet may cancel this campaign from the site (V5-PROGRAM-SPEC 1.0.5 §5.10), in the
 *          program's order (`creator_cancel_campaign`): the stored creator signs (a house campaign is the house's, and
 *          its cancel is the team panel's, never this page's), the campaign is Open, and no baker has joined and no
 *          sealed fee is open (`CancelAfterEntry`). Pure, so the page and the tests read the same rule; the program
 *          decides at the simulation and again on-chain.
 * Version: 0.1.0
 * Sprint:  34 (the site for v5)
 */
import { Origin, Status, type Campaign } from "@brot/sdk/read";

export type CancelState =
  /** Nothing to show: not the creator, or a house campaign. */
  | { show: false }
  /** The creator, but the cancel is past: entries came in, or the campaign left Open. */
  | { show: true; allowed: false; why: "entries" | "closed" }
  | { show: true; allowed: true; credit: boolean; sponsors: number };

export function cancelStateOf(c: Campaign, wallet: string | null): CancelState {
  if (wallet === null || c.origin === Origin.House || wallet !== c.creator) return { show: false };
  if (c.status !== Status.Open) return { show: true, allowed: false, why: "closed" };
  if (c.entriesOpen > 0 || c.sealedFeesOpen > 0 || c.poolYes + c.poolNo > 0n)
    return { show: true, allowed: false, why: "entries" };
  return { show: true, allowed: true, credit: c.creditUsed, sponsors: c.sponsorsCount };
}

/** The check `ActSheet` runs again at "Prepare": the same rule, as the words the page shows. */
export function cancelProblem(c: Campaign, wallet: string | null, words: { entries: string; closed: string }) {
  const state = cancelStateOf(c, wallet);
  if (!state.show) return words.closed;
  return state.allowed ? null : words[state.why];
}
