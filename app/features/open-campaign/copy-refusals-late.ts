/**
 * Purpose: the creation box's messages for rows 7 to 10 of `user_open_campaign`'s refusals (TP §3.4.10: the payment
 *          and the SOL/USD price, the pause and the terms the creator read, the fixed layout, the new campaign's id),
 *          beside ./copy-refusals.ts, which spreads them into its table; and SOL/USD's wait, which ./price-wait.ts
 *          names with its age.
 * Version: 0.1.0 (moved out of ./copy-refusals.ts, which passed 200 lines; the words unchanged)
 * Sprint:  45 (lane qw's fix round); the words are Sprints 19 to 34's
 */
import type { BrotErrorName } from "@brot/sdk/read";

import { DEVNET_PRICE_CADENCE } from "@/lib/pyth-cadence";

import type { RefusalCopy, RefusalPlace } from "./copy-refusals";

const fixed = (place: RefusalPlace, tag: string, text: string): RefusalCopy => ({ place, tag, text: () => text });
export const RELOAD = "Reload the page and try again.";
const SOL_USD_UNUSABLE = `The SOL/USD price account isn't one the program reads. ${RELOAD}`;
const SOL_USD_SHAKY = "The SOL/USD price is too uncertain right now. Try again in a minute.";
/**
 * Every opening in SOL, a Levain credit's included, waits for a SOL/USD price the program takes (price-wait.ts), with
 * its age and the program's limit when the box knows them; the page turns the button on by itself.
 */
export const SOL_USD_WAIT = (age: string | null, max: string | null) =>
  `The SOL/USD price is older than the program accepts${age && max ? `: it is ${age} old, and the program takes it up to ${max} old` : ""}. Openings wait for its next update (on devnet a new price is posted ${DEVNET_PRICE_CADENCE}); this page checks again every 15 seconds and turns the button on by itself.`;

export const LATE_REFUSALS: Partial<Record<BrotErrorName, RefusalCopy>> = {
  // Row 7: the payment.
  OpeningUsdBelowFee: fixed("usd", "Below the tier's price", "Opening costs at least the tier's price in SOL."),
  TierUnknown: fixed("usd", "Not a tier", "Pick one of the tiers: an opening pays its tier's exact price."),
  OpeningAboveMaxLamports: fixed(
    "after",
    "Price moved",
    "SOL/USD moved more than 1% since your quote, so the program refused the opening and took no opening payment.",
  ),
  SolUsdAccountMismatch: fixed("box", "Price unusable", `The SOL/USD price can't be used right now. ${RELOAD}`),
  SolUsdStale: fixed("box", "Waiting for the price", SOL_USD_WAIT(null, null)),
  SolUsdConfidenceTooWide: fixed("box", "Price uncertain", SOL_USD_SHAKY),
  SolUsdPriceNonPositive: fixed(
    "box",
    "Price unusable",
    "There is no valid SOL/USD price right now. Try again in a minute.",
  ),
  PriceExponentOutOfRange: fixed("box", "Price unusable", `The SOL/USD price can't be used right now. ${RELOAD}`),
  SolUsdWrongOwner: fixed("box", "Price unusable", SOL_USD_UNUSABLE),
  SolUsdBadLayout: fixed("box", "Price unusable", SOL_USD_UNUSABLE),
  SolUsdNotFullyVerified: fixed("box", "Price unusable", "The SOL/USD price isn't fully verified right now."),
  SolUsdWrongFeed: fixed("box", "Price unusable", SOL_USD_UNUSABLE),
  // Row 8: the pause and the terms the creator read.
  OpenWhilePaused: fixed(
    "box",
    "Paused",
    "The team paused entries and new campaigns. Payouts and refunds continue. Try again when they resume.",
  ),
  // Sprint 25: a team key opens only house campaigns (`house_open_campaign`), refused before the pause.
  TeamKeyOpensHouse: fixed(
    "box",
    "Team key",
    "A team key opens only house campaigns, never from this box. Connect another wallet to open one here.",
  ),
  // 2026-10-26: the admin opens no campaign, so the key that decides a contest never created what it decides.
  AdminOpensNoCampaign: fixed(
    "box",
    "Admin key",
    "The admin key opens no campaign. Connect another wallet to open one here.",
  ),
  CreationParamsChanged: fixed(
    "after",
    "Rules changed",
    "Brot's creation rules changed since this preview: the fees, the split or the price rules. Review the new ones before you sign.",
  ),
  // Row 9: no free text, a fixed layout.
  BadInstructionData: fixed("after", "Malformed", `This transaction is malformed. ${RELOAD}`),
  UnusedArgumentNotZero: fixed(
    "after",
    "Malformed",
    `This transaction carries a field its kind doesn't use. ${RELOAD}`,
  ),
  // Row 10: the campaign's id is new.
  AlreadyInitialized: fixed("after", "Already open", "A campaign with this id is already open."),
  WrongOwner: fixed("after", "Address taken", `Another account sits at this campaign's address. ${RELOAD}`),
};
