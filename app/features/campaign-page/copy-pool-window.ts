/**
 * Purpose: the words of a pool-average campaign's window on its page (Sprint 43 section 6; D-m vocabulary; English per
 *          L-01). The rule itself is copy.ts's `ruleText`.
 * Version: 0.1.0
 * Sprint:  43 (the pool-price kind's site)
 */

export const WINDOW = {
  title: "The window, as Brot's copy of the pool's record holds it",
  before: (at: string) =>
    `The window opens when entries close, ${at}. From then on, Brot's keeper copies the pool's record as it turns; anyone can.`,
  copied: (n: number) => `${n} of 11 parts copied. The keeper copies the pool's record as it turns; anyone can.`,
  part: (n: number, from: string) => `Part ${n} · from ${from}`,
  quiet: "Quiet",
  median: "Median of the 11 averages:",
  medianSoFar: "Median so far (provisional until all 11 are copied):",
  voids:
    "A part of the window went longer than the campaign's gap without a swap, or the pool's record turned past Brot's copy: the campaign will be voided and every entry refunded.",
} as const;
