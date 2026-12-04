/**
 * Purpose: which race scans outlive their open race (Sprint 56's fix round, coordinator and red team M1): a scan holding a `late` touch (race-state.ts)
 *          is kept while its pot is in review or contested, so the stage-1 page can offer that touch as the program's search proof
 *          (pot-reread-page.ts); it is forgotten, with the other scans of Cakes no longer open, once the pot is final.
 * Version: 0.1.0
 * Sprint:  56 (lane qc)
 */
import { Status } from "@brot/sdk/read";

/** The pots whose Cake resolved and that are not final: in review or contested. A race's `late` is kept for them (module documentation). */
export const lateKept = (
  pots: readonly { cakeAt: string; pot: { status: number } }[] | undefined,
): ReadonlySet<string> =>
  new Set(
    (pots ?? [])
      .filter((p) => p.pot.status === Status.InReview || p.pot.status === Status.Contested)
      .map((p) => String(p.cakeAt)),
  );
