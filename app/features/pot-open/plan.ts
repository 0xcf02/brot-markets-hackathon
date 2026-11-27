/**
 * Purpose: what the pot's creation box offers, reads and says before review, as pure functions (QUESTION-FORMATS-SPEC 1.0.5
 *          sections 3.4, 6.4, 6.5 and 14; Sprint 50's fix round): the shapes offered to a wallet (each only while its format's bit
 *          is on and its source is public, ../pot/gate.ts), the shape the draft really has (the first offered when its own is
 *          not), what the box reads (the chain's clock; a price question's live exponent; a Clock question's pace: each only for
 *          an offered shape and while the opener edits), whether the form is editable (a refusal or a failure leaves it editable:
 *          the way back), the question's end and the effective entry close the opener is told (section 3.4: the earlier of the
 *          pot's own and, for a Clock question, its lock), and the bounds read back in the units they are typed in.
 * Version: 0.1.0
 * Sprint:  50 (lane qw, the fix round)
 */
import {
  entriesCloseAt,
  formatScaled,
  formatUtc,
  projectedStart,
  type ChainTime,
  type EpochPace,
  type GlobalConfig,
  type PotAsk,
} from "@brot/sdk/read";

import { POT_COPY } from "../pot/copy";
import { potShapesOffered, type PotShape } from "../pot/gate";

export type OpenPlan = {
  /** The shapes offered to this wallet. */
  offered: PotShape[];
  /** The draft's shape, or the first offered when its own is not; `null` when none is: nothing of the box shows. */
  shape: PotShape | null;
  /** The box reads the chain (and what its shape needs) only while it is shown and the opener edits. */
  reading: boolean;
  exponent: boolean;
  pace: boolean;
  /** Sprint 52: a "which gets there first" question reads each of its prices' exponents (when its targets are prices). */
  exponents: boolean;
};

/** The steps at which the form can still be edited and "Review and sign" pressed: a refusal or a failure is a way back. */
export const EDITING_STEPS = ["idle", "refused", "failed", "declined", "unsure"] as const;
export const isEditing = (step: string): boolean => (EDITING_STEPS as readonly string[]).includes(step);

/** What the box offers and reads for `wallet` with the draft's `shape` at `step` (module documentation). */
export function openPlan(
  config: GlobalConfig | null | undefined,
  wallet: string | null,
  shape: PotShape,
  step: string,
): OpenPlan {
  const offered = potShapesOffered(config, wallet);
  const own = offered.includes(shape) ? shape : (offered[0] ?? null);
  const reading = own !== null && isEditing(step);
  return {
    offered,
    shape: own,
    reading,
    exponent: reading && own === "ranges",
    pace: reading && own === "slot",
    exponents: reading && own === "race",
  };
}

/** The question's end and when entries close, as the opener is told (section 3.4); `null` while the draft is not a question. */
export function closesOf(
  config: GlobalConfig,
  chain: ChainTime,
  ask: Pick<PotAsk, "deadlineAt" | "epochEnd">,
  clock: boolean,
  pace: EpochPace | null,
): { ends: string; closes: string } | null {
  try {
    const opens = chain.unixTimestamp;
    let close = entriesCloseAt(opens, ask.deadlineAt, config.schedule);
    if (clock && pace && ask.epochEnd !== undefined) {
      const lock = projectedStart(ask.epochEnd, chain, pace);
      if (lock < close) close = lock;
    }
    return {
      ends: `${POT_COPY.endsLabel}: ${formatUtc(ask.deadlineAt)}`,
      closes: `${POT_COPY.closeLabel}: ${formatUtc(close)}`,
    };
  } catch {
    return null;
  }
}

/**
 * The bounds of a ranges question read back in the units they are typed in ("US$60, US$70", "400 ms, 600 ms"), from the very
 * values the preparation was given and the exponent they were scaled at, so a scale error shows at the review step.
 */
export function boundsRead(
  values: readonly bigint[] | undefined,
  exponent: number | null,
  clock: boolean,
): string | null {
  if (!values || values.length === 0) return null;
  const one = (v: bigint) => {
    if (clock) return `${v} ms`;
    if (exponent === null) return null;
    const [whole, fraction = ""] = formatScaled(v, exponent).split(".");
    const trimmed = fraction.replace(/0+$/, "");
    return `US$${whole}${trimmed ? `.${trimmed}` : ""}`;
  };
  const parts = values.map(one);
  return parts.some((p) => p === null) ? null : parts.join(", ");
}
