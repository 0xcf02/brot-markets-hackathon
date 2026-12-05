/**
 * Purpose: what the proof panel reads of the seven question kinds that have a page (QUESTION-FORMATS-SPEC 1.0.8 section 3.3; kinds 11 to 15, 17 and
 *          18), split out of ./proof.ts to keep it under 200 lines: the counter each reader reads from the account's own bytes with the SDK's own
 *          reader (a pool's protocol or fee counter on its wrapped-SOL side, the older AMM's locked LP, a vault's performance fees, the hub's burned
 *          total), YES once it is at the target and, since a counter only grows, nothing for NO while it is below (the program records that at the
 *          deadline, never the page); a pepper_curve curve's raised amount, YES only for a curve stamped graduated; kind 14, whose window the program
 *          measures from the curve's own start, no value at all.
 * Version: 0.1.0
 * Sprint:  55 (lane qw)
 */
import {
  ammLockedLp,
  clmmSolFees,
  dammSolProtocolFees,
  hubBurnedTotal,
  kaminoPerformanceFees,
  pepperGraduated,
  readPepperCurve,
  type Campaign,
  type FetchedAccount,
} from "@brot/sdk/read";

import type { KindName } from "./kind-names";
import type { Proof } from "./proof";

/** A counter that only grows: the value, and YES once it is at the target (below it a read now decides nothing for NO). */
const counterProof = (value: bigint, target: bigint): Partial<Proof> => ({
  value,
  ifReadNow: value >= target ? "YES" : null,
});

/** The proof's reading of a question kind, or `null` for any other kind (a refusal of the reader is the caller's, as for every kind). */
export function questionRead(kind: KindName, c: Pick<Campaign, "target">, metric: FetchedAccount): Partial<Proof> | null {
  switch (kind) {
    case "damm-fees":
      return counterProof(dammSolProtocolFees(metric.owner, metric.data), c.target);
    case "clmm-fees":
      return counterProof(clmmSolFees(metric.owner, metric.data), c.target);
    case "amm-locked-lp":
      return counterProof(ammLockedLp(metric.owner, metric.data), c.target);
    case "kamino-vault-fees":
      return counterProof(kaminoPerformanceFees(metric.owner, metric.data), c.target);
    case "hub-burns":
      return counterProof(hubBurnedTotal(metric.owner, metric.data), c.target);
    case "pepper-curve": {
      // A curve's graduation is stamped by its own keeper, which Brot does not run: a read now says YES only for a curve stamped graduated.
      const curve = readPepperCurve(metric.owner, metric.data);
      return { value: curve.realSol, ifReadNow: pepperGraduated(curve) ? "YES" : null };
    }
    case "curve-within":
      // The window is measured from the curve's own start and decided by the program at the deadline: the page reads no value.
      return { value: null, ifReadNow: null };
    default:
      return null;
  }
}
