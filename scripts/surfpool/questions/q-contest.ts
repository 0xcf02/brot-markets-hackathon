/**
 * Purpose: the contests of the question runs beyond the Cakes' own (fix round, QUESTION-FORMATS-SPEC 7.8), SOL and USDC: a team key opens
 *          stage 1 inside the review window, every entry is tallied, and the contest ends at the stage the run EXPECTS (asserted, not
 *          logged). `4c` the price touch (kind 0, the feed's account re-read: stage 1), `4x` the same touch whose contest the team sends
 *          up and the admin VOIDS (`TeamOutsideCause`): every wallet paid back to the unit, `21c` the stake pool kind, `26c` a house
 *          pool-counter campaign (kind 11), `121c` the ledger question R3 (its post cannot be re-read: the admin confirms at stage 2).
 *          The Cakes' contests are 53 (stage 1), 53x (void), 55 (stage 2) and the pots' 63.
 * Version: 0.1.0
 * Sprint:  56 (lane qp, fix round)
 */
import { jito } from "./q-kinds";
import { run as house } from "./q-house";
import { run as ledger } from "./q-ledger";
import { touch } from "./q-touch";
import type { Scenario } from "./scenarios";

export const contestRuns: Record<string, Scenario> = {
  "4c": touch("4c", "SOL", false, 2n, false, { stage: 1 }),
  "4x": touch("4x", "SOL", false, 2n, false, { stage: 2, void: true }),
  "21c": jito("21c", { stage: 1 }),
  "26c": (w, u) => house(w, u, "26", { stage: 1 }),
  "121c": (w, u) => ledger(w, u, 121, { stage: 2 }),
};
