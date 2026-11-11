/**
 * Purpose: the words of Turbo at entry and in the review (V5-PROGRAM-SPEC 1.0.5 §5.7; Sprint 34; D-m vocabulary): the
 *          option, its surcharge at the campaign's own rate, the live estimate of what the Turbo comes back as if the
 *          entry's side wins or loses, and the plain notice that the estimate does not apply the viability rule (Sprint
 *          28's open question, kept as built). Every rate is the campaign's, passed in.
 * Version: 0.1.0
 * Sprint:  34 (the site for v5)
 */
import { pct } from "./copy";

export const TURBO = {
  option: "Add Turbo",
  what: (surchargeBps: number, feeBps: number) =>
    `Turbo adds ${pct(surchargeBps)} of your entry on top, into a separate Turbo pool. If your side wins you share the losing side's Turbo; Brot keeps ${pct(feeBps)} of the losing side's Turbo only.`,
  surcharge: (sol: string) => `Turbo: ${sol} SOL on top of the entry`,
  ifWins: (sol: string) => `If your side wins, about ${sol} SOL of Turbo comes back`,
  ifLoses: (sol: string) => `if it loses, about ${sol} SOL`,
  estimate:
    "An estimate from the Turbo pool as it stands now; it moves until entries close, and it does not apply the rule that refunds a pot whose losing side is too small to pay its fees (then every Turbo comes back whole).",
  off: "Turbo is not open on this campaign.",
  review: "Turbo",
  rowPaid: (sol: string, unit = "SOL") => `Turbo on top: ${sol} ${unit}`,
  rowBack: (sol: string, unit = "SOL") => `Of what reached you, Turbo: ${sol} ${unit}`,
} as const;
