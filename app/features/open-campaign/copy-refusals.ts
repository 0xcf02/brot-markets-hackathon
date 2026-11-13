/**
 * Purpose: one message for each refusal of `user_open_campaign` (TP §3.4.10, rows 1 to 10; D-m vocabulary; English per
 *          L-01), keyed by the program's error name, with the slot of the box it belongs to and a short tag for the
 *          button. The words follow the Sprint -1 spec (prototype-lab/campaigns/js/screens/open-signing.js), fitted to
 *          the program's actual errors. Row 6 has no refusal: the fees and the share are read from the program, never
 *          typed. tests/site/open-refusals.test.ts checks every error with a row has its message here, and sends each
 *          refused case straight to the program.
 * Version: 0.5.4 (Sprint 43: the pool average; 0.5.3, Sprint 34: the tier's price, never US$500; 0.5.2,
 *          2026-10-26: the admin refused, no limit on open campaigns; 0.5.1, Sprint 25: a team key refused; 0.5.0, Sprint 24: the tier, the duplicate question, …)
 * Sprint:  19 (site: open a campaign); the sixth kind (`DbcGraduated`); 24; 25; 34; 43 (the pool average)
 */
import type { BrotErrorName } from "@brot/sdk/read";

import { DEVNET_PRICE_CADENCE } from "@/lib/pyth-cadence";

import { POOL_REFUSALS } from "./copy-refusals-pool";
import type { Slot } from "./draft";

/** Where a refusal shows: a slot of the box, the box as a whole, or only once the program answered. */
export type RefusalPlace = Slot | "box" | "after";

/** What a refusal's text may name: the program that must own the account, the kind, the account in words. */
export type RefusalContext = { owner: string; kind: string; phrase: string };
export type RefusalCopy = { place: RefusalPlace; tag: string; text: (ctx: RefusalContext) => string };

const fixed = (place: RefusalPlace, tag: string, text: string): RefusalCopy => ({ place, tag, text: () => text });
const RELOAD = "Reload the page and try again.";
const SOL_USD_UNUSABLE = `The SOL/USD price account isn't one the program reads. ${RELOAD}`;
const SOL_USD_SHAKY = "The SOL/USD price is too uncertain right now. Try again in a minute.";
/**
 * Every opening in SOL, a Levain credit's included, waits for a SOL/USD price the program takes (price-wait.ts), with
 * its age and the program's limit when the box knows them; the page turns the button on by itself.
 */
export const SOL_USD_WAIT = (age: string | null, max: string | null) =>
  `The SOL/USD price is older than the program accepts${age && max ? `: it is ${age} old, and the program takes it up to ${max} old` : ""}. Openings wait for its next update (on devnet a new price is posted ${DEVNET_PRICE_CADENCE}); this page checks again every 15 seconds and turns the button on by itself.`;
/** A graduation campaign's account in words (KIND_WORDS.curve.phrase): its target refusals are its curve's. */
const CURVE = "DBC pool";
/** A pool-average campaign's account in words (KIND_WORDS.average.phrase, Sprint 43). */
const RAYDIUM = "Raydium pool";

export const REFUSALS: Partial<Record<BrotErrorName, RefusalCopy>> = {
  // Section 5.9: one campaign per question (Sprint 24).
  DuplicateQuestion: fixed("box", "Already asked", "A campaign already asks this. Change the target or the deadline."),
  // Row 1: the kind.
  UnknownReaderKind: fixed("kind", "Unknown kind", `That kind doesn't exist. ${RELOAD}`),
  ReaderKindNotOpen: {
    place: "kind",
    tag: "Opens later",
    text: ({ phrase }) =>
      phrase === CURVE
        ? "Graduation campaigns aren't open on this network yet. They open on mainnet once the audits cover their reader."
        : phrase === RAYDIUM
          ? "Pool-average campaigns aren't open on this network now. The team switches them on and sets their limits; on mainnet they wait for the audits."
          : "This kind isn't open yet. It opens once a YES has been recorded for it on devnet. The kinds marked open are.",
  },
  // Row 2: the account fits the kind.
  ReaderWrongOwner: {
    place: "account",
    tag: "Account refused",
    text: ({ owner, kind, phrase }) =>
      phrase === "token mint"
        ? "This account isn't a classic SPL token mint, so it can't back a burn campaign. Token-2022 mints aren't supported."
        : `This account isn't owned by ${owner}, so it can't back a ${kind.toLowerCase()} campaign.`,
  },
  ReaderBadLayout: {
    place: "account",
    tag: "Account refused",
    text: ({ phrase }) => `Right owner, but this isn't a ${phrase}.`,
  },
  MetricAccountMismatch: fixed("feed", "Wrong price account", "This isn't the price account the program reads for that feed."),
  MintAuthorityLive: fixed(
    "account",
    "Can still be minted",
    "This token can still be minted, so its supply could grow. Burn campaigns need a revoked mint authority.",
  ),
  StakePoolNotUpdating: fixed(
    "account",
    "Pool not updating",
    "This stake pool stopped updating: its last update is more than one epoch old.",
  ),
  // Row 2, a Meteora launch curve (the graduation kind).
  CurveHasTransferHook: fixed(
    "account",
    "Transfer hook",
    "This Meteora launch uses a transfer-hook token. Graduation campaigns take plain launch pools only, for now.",
  ),
  CurveConfigMismatch: fixed("after", "Wrong curve config", `This isn't the config this Meteora pool uses. ${RELOAD}`),
  CurveNotInSol: fixed(
    "account",
    "Not priced in SOL",
    "This launch curve is priced in another token. Graduation campaigns take curves priced in SOL only.",
  ),
  CurveTooSmall: fixed(
    "account",
    "Curve too small",
    "This curve graduates below 85 SOL. Graduation campaigns need a curve of at least 85 SOL.",
  ),
  MirrorAuthorityMismatch: fixed(
    "account",
    "Not Brot's mirror",
    "This record was not written by Brot's check-in mirror. Check-in campaigns read the mirror's own record only.",
  ),
  MirrorStale: fixed(
    "account",
    "Copy stopped",
    "Brot's check-in mirror has not copied mainnet in the last 15 minutes. Try again once it is writing.",
  ),
  ...POOL_REFUSALS,
  // Row 3: the target.
  TargetAlreadyTouched: {
    place: "target",
    tag: "Already met",
    text: ({ phrase }) =>
      phrase === CURVE
        ? "This curve has already completed, so the campaign would be decided the moment it opens. Pick a launch still on its curve."
        : phrase === RAYDIUM
          ? "The pool's price is already past this target. Pick one on the other side of the price now."
          : "Already met: the campaign would be decided the moment it opens. Pick a target the account hasn't reached yet.",
  },
  TargetTooClose: {
    place: "target",
    tag: "Too close",
    text: ({ phrase }) =>
      phrase === CURVE
        ? "This curve is more than 90% full. Graduation campaigns need at least 10% of the curve still to raise."
        : phrase === RAYDIUM
          ? "Too close. Keep the target at least the kind's distance (10% by default) from both the pool's price now and its average of the last ten minutes."
          : "Too close to the value now. Keep at least 1% between them; for a price, from the edge of the price's confidence band.",
  },
  TargetUnreachable: fixed(
    "target",
    "Too far",
    "Too far from the price now. The target must be within ten times the price, up or down, and above zero.",
  ),
  TargetNotThreshold: fixed(
    "target",
    "Not the threshold",
    "A graduation campaign's target is the curve's own graduation threshold, and nothing else.",
  ),
  // Row 4: the price kind's feed.
  FeedNotOnList: fixed("feed", "Feed not listed", "This feed isn't on the program's list of price feeds."),
  PriceNotFullyVerified: fixed("feed", "Not verified", "This price isn't fully verified right now."),
  PriceWrongFeed: fixed("feed", "Wrong feed", "This account carries another asset's price."),
  PriceStale: fixed(
    "feed",
    "Not fresh",
    `No fresh price for this feed right now. On devnet a new price is posted ${DEVNET_PRICE_CADENCE}; this page checks again every 15 seconds.`,
  ),
  PriceConfidenceTooWide: fixed(
    "feed",
    "Too uncertain",
    "The confidence band of this feed's price is wider than 0.5% of the price right now. Try again in a minute.",
  ),
  PriceNonPositive: fixed("feed", "No valid price", "This feed reports no valid price right now."),
  InvalidDirection: fixed("feed", "Pick a direction", "Pick a direction: reaches or goes above, or falls to or below."),
  // Row 5: the duration and the epoch.
  DeadlineNotDayEnd: fixed(
    "deadline",
    "Not a day's end",
    "A check-in campaign ends exactly when one of the event's days ends, as Brot's mirror counts them.",
  ),
  DurationTooShort: fixed(
    "deadline",
    "Deadline too soon",
    "The deadline is sooner than the shortest campaign allowed.",
  ),
  DurationTooLong: fixed("deadline", "Deadline too far", "The deadline is past the longest campaign allowed."),
  ScheduleOutOfRange: fixed(
    "deadline",
    "Deadline too soon",
    "Entries would close before the campaign opens. Pick a later deadline.",
  ),
  EpochAlreadyStarted: fixed("epoch", "Epoch started", "That epoch has already started. Pick a later one."),
  EpochAfterDeadline: fixed(
    "epoch",
    "Epoch after the deadline",
    "That epoch may start after the deadline. Pick an earlier one, or a later deadline.",
  ),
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

/** The message of a refusal, or a plain one naming the program's error when no row covers it. */
export function refusalCopy(name: BrotErrorName): RefusalCopy {
  return REFUSALS[name] ?? fixed("after", "Refused", `The program refused this opening (${name}).`);
}
