/**
 * Purpose: the claim every `pot_guess_recount` carries (QUESTION-FORMATS-SPEC 1.0.6 section 6.7; Sprint 53, the pair pass, decision D2). A pass
 *          carries the caller's radius beside the program's median, and a RIGHT claim ends the search at the pass it lands, so the keeper sends
 *          the radius it computed from the public data in EVERY recount and never lets the builder's default of 0 stand in for it. The claim
 *          is the one function's (`rightGuessRadius`, guess-radius.ts), read once for the pot and kept while its passes run (a pot another wallet
 *          resolved with a wrong radius has none from the resolution). A read that fails keeps the recount waiting on the claim's own counter
 *          (`recount:<cake>`, the ordinary back-off), says `claim_unread` after `CLAIM_ALERT_TRIES` failures, and after `CLAIM_WAIT_MS` (an
 *          hour) of them sends the claim 0 (a claim only if 0 is a distance of the grid, else the program's median alone goes on: at most
 *          floor(log2(distances)) + 1 passes in all, whatever the claims), said as `claim_zero`: the same two rules as the resolution's.
 * Version: 0.1.0
 * Sprint:  53 (lane qs)
 */
import type { Alerter } from "./alert";
import type { CakeMemory } from "./cake-memory";
import { CLAIM_ALERT_TRIES, CLAIM_WAIT_MS } from "./cake-resolve";
import { noteUnread, recountKey } from "./claim-unread";
import { claimKey, dropClaim, guessClaim, type ClaimReader } from "./guess-radius";
import type { LandingContext } from "./landing";
import type { PotAt } from "./pot-chain";
import type { PotStep } from "./pot-plan";

type Deps = { memory: CakeMemory; alerter: Pick<Alerter, "alert"> | null; log: (event: string, fields: Record<string, unknown>) => void };

/** The pass a recount of ours started carrying the claim, by the claim's key: the pass that failed in spite of it ends the claim (L1). */
const carried = new WeakMap<object, Map<string, number>>();
const carriedOf = (holder: object) => carried.get(holder) ?? carried.set(holder, new Map()).get(holder)!;

/**
 * A recount of ours landed carrying the claim, so `pass` (the one it started) is the claim's: if that pass fails, the claim was not the program's
 * (a node answered the right number of entries with wrong contents, a rule that drifted), and the next recount READS it again instead of sending the
 * same one for ever (the fix round, coordinator L1; one `getProgramAccounts` a failed pass at the worst, against the claim-less passes).
 */
export const noteCarried = (holder: object, at: PotAt, pass: number) =>
  void carriedOf(holder).set(claimKey(at.address, at.cake!.content.opensAt), pass);

/** The claim for `at`'s recount: the radius, or null while the read of the entries fails and the hour is not over (the recount waits). */
export async function recountClaim(
  deps: Deps,
  landing: LandingContext,
  at: PotAt,
  nowMs: number,
  minSlot: bigint | null,
  read?: ClaimReader,
): Promise<bigint | null> {
  const [cake, own] = [at.cake!, `recount:${at.cakeAt}`];
  const opensAt = cake.content.opensAt;
  if (!deps.memory.mayTry(own, nowMs)) return null;
  const key = claimKey(at.address, opensAt);
  const carriedPass = carriedOf(deps.memory).get(key);
  if (carriedPass !== undefined && carriedPass === at.pot.guess?.pass) {
    // The pass our own recount started has failed: the claim it carried was not the program's. Read it again (it may be the same).
    carriedOf(deps.memory).delete(key);
    dropClaim(deps.memory, at.address, opensAt); // the value only: the unread counter keeps its hour
  }
  try {
    const radius = await guessClaim(deps.memory, landing.rpc, { address: at.address, cake, opensAt, minSlot }, read);
    deps.memory.done(own);
    return radius;
  } catch (error) {
    const unread = noteUnread(deps.memory, recountKey(key), nowMs); // the recount's own counter, not the resolution's (differential L2)
    deps.log("guess-claim", { pot: at.address, tries: unread.count, detail: error instanceof Error ? error.message : String(error) });
    const detail = { pot: at.address, tries: unread.count, minutes: Math.floor(unread.forMs / 60_000), runbook: "guess-pass" };
    const say = (stage: string) => {
      if (deps.memory.firstAlert(`guess_pass:${at.cakeAt}:${stage}:recount`))
        deps.alerter?.alert("guess_pass", `${at.cakeAt}:${stage}:recount`, { ...detail, stage });
    };
    if (unread.count >= CLAIM_ALERT_TRIES) say("claim_unread");
    if (unread.forMs < CLAIM_WAIT_MS) {
      deps.memory.failed(own, nowMs);
      return null;
    }
    say("claim_zero");
    return 0n;
  }
}

/** `steps` with the claim in each `pot_guess_recount` (read once for the pot); a recount whose claim is not there yet is left out of the round. */
export async function withRecountClaims(
  deps: Deps,
  landing: LandingContext,
  at: PotAt,
  steps: readonly PotStep[],
  nowMs: number,
  minSlot: bigint | null,
  read?: ClaimReader,
): Promise<PotStep[]> {
  if (!steps.some((s) => s.kind === "guessRecount" && s.radius === undefined)) return [...steps];
  const radius = await recountClaim(deps, landing, at, nowMs, minSlot, read);
  return steps.flatMap((s): PotStep[] => {
    if (s.kind !== "guessRecount" || s.radius !== undefined) return [s];
    return radius === null ? [] : [{ ...s, radius }];
  });
}
