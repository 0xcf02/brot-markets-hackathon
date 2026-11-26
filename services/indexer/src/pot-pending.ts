/**
 * Purpose: what Brot's fee on a pot waits to move (QUESTION-FORMATS-SPEC 1.0.5 sections 7.2 and 7.6; Sprint 51, lane qs,
 *          carried from Sprint 50's open items: "the team panel's pending fees do not show a pot's fee"), pure, from the
 *          folded opening (pot-fold.ts): once `pot_finalize` took the snapshot and until `pot_collect_fee` moves the fee, the
 *          amount the program will move (`settle_books.rs`'s `kept`). A `Split` or `NobodyRight` pot keeps the fee not given to
 *          the creator's share, the opening fee, the Turbo's fee and, for a house pot, its whole share: the SDK's `potSnapshot`
 *          is run on the snapshot's own books and held to the event (its fee and share must equal `PotFinalized`'s, or the
 *          amount is "unknown", never guessed); a `OneSided` pot keeps the one-sided fees its settlements recorded and the
 *          opening fee, known only once every entry is settled; a `Refund` keeps what the void leaves to Brot (a house failure
 *          returns the opening fee, an outside cause keeps it). A pot not finalized has no pending fee yet: its range depends
 *          on a verdict not known, and is not served. The figure is `null` when nothing is pending (not finalized, fee
 *          collected, closed), a decimal string when exact, and `"unknown"` when the books do not let the indexer say.
 * Version: 0.1.0
 * Sprint:  51 (lane qs)
 */
import { Origin, PotSettleMode, potSnapshot, potVoidClass, VoidReason, type PotInput } from "@brot/sdk/read";

import type { Facts } from "./pot-fold";

export const UNKNOWN = "unknown";

/** `null` (nothing pending), a decimal amount (exact) or "unknown". */
export function pendingOf(f: Facts): string | null {
  const fin = f.finalized;
  if (fin === null || f.fee !== null || f.closed !== null) return null;
  const o = f.opened;
  // Held to the event (red team L5): a prize added after the opening and a void with no reason are books this mirror does not
  // price (`sponsorPrize` is not in the event stream's totals; `None` is not `Decided`), so they are "unknown", never a figure.
  if (f.prizeAdded || (fin.settleMode === PotSettleMode.Refund && fin.voidReason === VoidReason.None)) return UNKNOWN;
  try {
    if (fin.settleMode === PotSettleMode.OneSided) {
      const entries = [...f.entries.values()];
      if (entries.length === 0 || entries.some((e) => e.settled === null)) return UNKNOWN;
      return (entries.reduce((n, e) => n + e.settled!.oneSidedFee, 0n) + o.openingFee).toString();
    }
    const late = f.answers.reduce((n, a) => n + a.late, 0n);
    const input: PotInput = {
      verdict:
        fin.settleMode === PotSettleMode.Refund && fin.voidReason !== VoidReason.None
          ? { kind: "Void", voidClass: potVoidClass(fin.voidReason) ?? "OutsideCause" }
          : { kind: "Decided" },
      sums: {
        ...{ right: fin.earlyRight, wrong: fin.earlyWrong, weightedRight: fin.weightedRight, late },
        ...{ turboRight: 0n, turboWrong: 0n, weightedTurboRight: 0n, lateTurbo: 0n },
        holders: f.answers.filter((a) => a.pool - a.late > 0n).length,
      },
      ...{ guess: false, prize: o.prizeLamports, openingFee: o.openingFee, sponsorPrize: 0n },
      ...{ feeBps: o.feeBps, feeCapBps: o.feeCapBps, oneSidedFeeBps: o.oneSidedFeeBps },
      creatorShareBps: o.creatorShareBps,
    };
    const snap = potSnapshot(input);
    if (fin.settleMode === PotSettleMode.Refund) return snap.brotKeeps.toString();
    // The snapshot must be the program's: its fee and share equal the event's, else the books carry something unseen.
    if (snap.mode !== fin.settleMode || snap.fee !== fin.fee || snap.share !== fin.share) return UNKNOWN;
    const house = o.origin === Origin.House ? snap.share : 0n;
    return (snap.brotKeeps + house + fin.turboFee).toString();
  } catch {
    return UNKNOWN; // a refusal of the mirror is a book it cannot read, never a figure
  }
}
