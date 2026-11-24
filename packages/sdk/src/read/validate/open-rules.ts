/**
 * Purpose: the opening's rules that read no account, in the program's order: the argument sizes (row 9), row 1's byte
 *          (the kind names a reader), the canonical arguments (a field the kind does not use is zero, D-j), row 4's feed
 *          list and the tier byte; and the rules on the config: the kind's switch and a paid tier the table offers
 *          (`Tier.None` for nobody since Sprint 25). Mirrors programs/brot-markets/src/instructions/campaigns/
 *          open_campaign/rules.rs and checks/opening.rs.
 * Version: 0.3.3 (Sprint 46: kind 10 takes an epoch, `measuredByEpoch` from ../math/question.ts; 0.3.2, Sprint 44: row 1
 *          by the cluster's list of kinds; 0.3.1, Sprint 43: the pool-price kind's direction; 0.3.0, Sprint 25:
 *          `Tier.None` refused to every signer, a team key refused before it; 0.2.0, Sprint 24: the tier argument)
 * Sprint:  05 (SDK); 24; 25; 43; 44; 46
 */
import { refuse } from "../errors";
import { allZero, bytesToHex } from "../bytes";
import { clusterKnowsKind, type Cluster } from "../clusters";
import { Direction, ReaderKind, Tier } from "../constants";
import { feedsOf, type FeedCluster } from "../feeds";
import { I128_MAX, I128_MIN, I64_MAX, I64_MIN, U64_MAX } from "../math/integers";
import { measuredByEpoch } from "../math/question";
import type { OpenArgsV1 } from "./open-v1";

/** The opening's arguments as the program receives them (`OpenCampaignArgs`); V1's three optional (Sprint 37b). */
export type OpenArgs = {
  id: bigint;
  /** The tier byte: 1 Loaf, 2 Batch, 3 Bakery; 0 `None` is refused since Sprint 25 (a free opening is a credit's or the house's). */
  tier: number;
  /** The kind byte; any value 0 to 255 can be sent, only 0 to 5 name a reader. */
  kind: number;
  /** The direction byte; 0 (`Above`) for every kind but the price kind. */
  direction: number;
  /** 32 bytes; zero for every kind but the price kind. */
  feedId: Uint8Array;
  target: bigint;
  deadlineAt: bigint;
  maxLamports: bigint;
  epoch: bigint;
  expectedParamsVersion: number;
} & OpenArgsV1;

const inRange = (value: bigint, min: bigint, max: bigint) => typeof value === "bigint" && value >= min && value <= max;
const isByte = (value: number) => Number.isInteger(value) && value >= 0 && value <= 255;

/**
 * Row 9: every argument fits the fixed layout the program reads (`BadInstructionData` otherwise; no
 * instruction could carry it). No argument is text (D-j).
 */
export function checkArgumentSizes(args: OpenArgs): void {
  const fits =
    inRange(args.id, 0n, U64_MAX) &&
    isByte(args.tier) &&
    isByte(args.kind) &&
    isByte(args.direction) &&
    args.feedId instanceof Uint8Array &&
    args.feedId.length === 32 &&
    inRange(args.target, I128_MIN, I128_MAX) &&
    inRange(args.deadlineAt, I64_MIN, I64_MAX) &&
    inRange(args.maxLamports, 0n, U64_MAX) &&
    inRange(args.epoch, 0n, U64_MAX) &&
    Number.isInteger(args.expectedParamsVersion) &&
    args.expectedParamsVersion >= 0 &&
    args.expectedParamsVersion <= 0xffff_ffff;
  if (!fits) refuse("BadInstructionData");
}

/**
 * Row 1's byte (`opening_kind`): a byte the cluster's build names in `ReaderKind` (`UnknownReaderKind`). Since Sprint 44
 * the builds differ (../clusters.ts): devnet's names kinds 0 to 19, mainnet's 0 to 8. A named kind that does not open
 * (kind 6, retired; kinds 9 to 19 before their readers) passes here and is refused at its reader's step.
 */
export function openingKind(byte: number, cluster: Cluster): ReaderKind {
  if (!clusterKnowsKind(cluster, byte)) refuse("UnknownReaderKind");
  return byte as ReaderKind;
}

/** The tier byte (`opening_tier`): `None`, `Loaf`, `Batch` or `Bakery` (`TierUnknown` for any other byte). */
export function openingTier(byte: number): Tier {
  if (byte !== Tier.None && byte !== Tier.Loaf && byte !== Tier.Batch && byte !== Tier.Bakery) refuse("TierUnknown");
  return byte as Tier;
}

/** Row 1 at run time (`checks::kind_enabled`): the kind's bit, `1 << kind`, in `kinds_enabled` (`ReaderKindNotOpen`). */
export function requireKindEnabled(kind: ReaderKind, kindsEnabled: number): void {
  if ((kindsEnabled & (1 << kind)) === 0) refuse("ReaderKindNotOpen");
}

/**
 * The tier (`checks::tier_paid`, `checks::tier_offered`): a paid tier, one of the table's first `count` slots, each
 * `TierUnknown`. Since Sprint 25 nobody opens free through `user_open_campaign`: a team key is refused first
 * (`TeamKeyOpensHouse`), and `Tier.None` from anyone else here.
 */
export function requireTierOffered(tier: Tier, count: number): void {
  if (tier === Tier.None) refuse("TierUnknown");
  if (tier > count) refuse("TierUnknown");
}

/** The kinds read in a named epoch (`ReaderKind::measured_by_epoch`): today's two, and kind 10 since Sprint 46. */
export { measuredByEpoch };

/**
 * The canonical arguments (`canonical_direction`) and the feed list (`require_listed_feed`): a valid
 * direction byte; for a kind other than the price kind a zero feed, and `Above` but on the pool-price kind; `epoch` zero for a kind
 * not read by epoch; a price campaign's feed on the cluster's compiled list. Returns the direction.
 */
export function canonicalArguments(kind: ReaderKind, args: OpenArgs, cluster: FeedCluster): Direction {
  if (args.direction !== Direction.Above && args.direction !== Direction.Below) refuse("InvalidDirection");
  const direction = args.direction as Direction;
  // The closing-price kind (catalogue V3) names a feed and a direction, as the price kind.
  const isPrice = kind === ReaderKind.PriceTouch || kind === ReaderKind.PriceAtClose;
  // Sprint 43: the pool-price kind reads a direction too (at or above, at or below), and no feed.
  const readsDirection = isPrice || kind === ReaderKind.PoolPriceAverage;
  if ((!isPrice && !allZero(args.feedId)) || (!readsDirection && direction !== Direction.Above))
    refuse("UnusedArgumentNotZero");
  if (!measuredByEpoch(kind) && args.epoch !== 0n) refuse("UnusedArgumentNotZero");
  if (isPrice) {
    const hex = bytesToHex(args.feedId);
    if (!feedsOf(cluster).some(([listed]) => listed === hex)) refuse("FeedNotOnList");
  }
  return direction;
}
