/**
 * Purpose: what the summary says for the config's sections (Sprint 23, V5-PROGRAM-SPEC section 3.2): every value an
 *          admin signs in `admin_initialize_config`, `admin_set_creation_params` and the six section setters, in words,
 *          so the admin sees the whole section the call replaces.
 * Version: 0.0.3 (Sprint 23's scaffold: the credits ceiling, and the features by name, an unknown bit said so)
 * Sprint:  23 (v5 foundations; `paramsText` moved here from ./summary-other.ts)
 *
 * Until Sprint 24 an opening reads the tier table's Loaf slot only, and the schedule, the limits, the roles, the
 * switches and the kind parameters are stored and read by nothing: the texts say so, so no admin believes a value
 * already acts.
 */
import { bytesToHex, type Bytes } from "../read/bytes";
import { FEATURES, SECTION_LIMITS } from "../read/constants";
import { formatBps, formatSol } from "../read/format";

type Params = {
  feeBps: number;
  oneSidedFeeBps: number;
  maxOpenCampaigns: number;
  minEntryLamports: bigint;
  solUsdFeedId: Bytes;
  maxPriceAge: number;
  maxPriceConfBps: number;
  campaignMaxAge: number;
  entryPriceMaxAge: number;
  minEntryUsd: bigint;
  sealedFloorUsd: bigint;
  sealedPrizeBps: number;
};
type Tier = { priceUsd: bigint; prizeBps: number; creatorShareBps: number };
type Tiers = { count: number; tiers: readonly Tier[] };
type Schedule = Record<
  | "minDurationSecs"
  | "maxDurationSecs"
  | "entryCloseBps"
  | "entryCloseFloorSecs"
  | "entryCloseShortBps"
  | "entryCloseCapSecs"
  | "reviewMultiplier"
  | "reviewMinSecs"
  | "reviewMaxSecs"
  | "contestStage1Secs"
  | "contestStage2Secs"
  | "questionDeadlineGridSecs",
  number
>;
type Limits = {
  sponsorMinUsd: bigint;
  sponsorMaxUsd: bigint;
  maxSponsors: number;
  seederMinUsd: bigint;
  seederMaxUsd: bigint;
  seederWindowBps: number;
  turboSurchargeBps: number;
  turboFeeBps: number;
  voucherValiditySecs: number;
  houseShareBps: number;
  houseKinds: number;
  creditsMax: readonly number[];
};
type Roles = { creditsAuthority: string; houseOpener: string; voucherAuthority: string };
type Switches = { kindsEnabled: number; featuresEnabled: number };

const ZERO = "11111111111111111111111111111111";
const TIER_NAMES = ["Loaf", "Batch", "Bakery", "a fourth tier"];
/** `ReaderKind`'s names, by byte (enums.rs). */
const KINDS = [
  "PriceTouch",
  "SupplyAtMost",
  "DammV2LockedAtLeast",
  "StakePoolTvlAtLeast",
  "StakeAtLeast",
  "DbcGraduated",
];

/** The kinds of a bitmask, one bit per `ReaderKind`, and any bit past them by number, which the program refuses. */
function kindsText(mask: number): string {
  const names: string[] = [];
  for (let bit = 0; bit < 32; bit++) {
    if ((mask >>> bit) & 1) names.push(KINDS[bit] ?? `kind ${bit} (no such kind: the program refuses it)`);
  }
  return names.length === 0 ? "none" : names.join(", ");
}

/** Every creation parameter, in words. */
export function paramsText(p: Params): string {
  return [
    `Brot's fee ${formatBps(p.feeBps)} of the losing side`,
    `a one-sided pot's fee ${formatBps(p.oneSidedFeeBps)}`,
    `at most ${p.maxOpenCampaigns} open campaigns`,
    `entries from ${formatSol(p.minEntryLamports)} SOL`,
    `SOL/USD feed ${bytesToHex(p.solUsdFeedId).slice(0, 8)}…`,
    `prices at most ${p.maxPriceAge} s old, confidence within ${formatBps(p.maxPriceConfBps)}`,
    `campaign readings at most ${p.campaignMaxAge} s old`,
    `sealed entries from US$${p.sealedFloorUsd} with ${formatBps(p.sealedPrizeBps)} in the pot`,
    `stored for later sprints: join prices at most ${p.entryPriceMaxAge} s old, a minimum entry of US$${p.minEntryUsd}`,
  ].join("; ");
}

/** The tiers offered, in slot order; until Sprint 24 an opening pays the Loaf's price only. */
export function tiersText(t: Tiers): string {
  const offered = t.tiers
    .slice(0, t.count)
    .map(
      (tier, i) =>
        `${TIER_NAMES[i] ?? `tier ${i + 1}`} US$${tier.priceUsd}, ${formatBps(tier.prizeBps)} of the price as prize, the creator's share ${formatBps(tier.creatorShareBps)} of the entries`,
    );
  const known = SECTION_LIMITS.tiersKnown;
  const count =
    t.count > known ? ` (${t.count} tiers, more than the ${known} the program knows: the program refuses it)` : "";
  const hidden = t.tiers.slice(t.count).some((x) => x.priceUsd !== 0n || x.prizeBps !== 0 || x.creatorShareBps !== 0)
    ? " (a slot past the count is not zero: the program refuses it)"
    : "";
  return `${offered.join("; ") || "no tier (the program refuses it)"}${count}${hidden}; until Sprint 24 a paid opening pays the Loaf's price`;
}

/** The schedule section, stored and read by nothing until Sprint 24. */
export function scheduleText(s: Schedule): string {
  const max = s.maxDurationSecs === 0 ? "no maximum" : `at most ${s.maxDurationSecs} s`;
  return [
    `campaigns from ${s.minDurationSecs} s, ${max}`,
    `entries close ${formatBps(s.entryCloseBps)} of the duration before the deadline, at least the smaller of ${s.entryCloseFloorSecs} s and ${formatBps(s.entryCloseShortBps)} of it, at most ${s.entryCloseCapSecs} s`,
    `review window ${s.reviewMultiplier}× the duration, from ${s.reviewMinSecs} s to ${s.reviewMaxSecs} s`,
    `contest stages ${s.contestStage1Secs} s and ${s.contestStage2Secs} s`,
    `question deadlines on a ${s.questionDeadlineGridSecs} s grid`,
    "stored, read by nothing until Sprint 24",
  ].join("; ");
}

/** The limits section, stored and read by nothing until Sprints 25 to 28. */
export function limitsText(l: Limits): string {
  return [
    `sponsor prizes US$${l.sponsorMinUsd} to US$${l.sponsorMaxUsd}, at most ${l.maxSponsors} a campaign`,
    `seeder entries US$${l.seederMinUsd} to US$${l.seederMaxUsd}, in the first ${formatBps(l.seederWindowBps)} of the entry window`,
    `Turbo ${formatBps(l.turboSurchargeBps)} on top, Brot's part ${formatBps(l.turboFeeBps)} of the losing side's Turbo`,
    `vouchers valid ${l.voucherValiditySecs} s`,
    `house campaigns' share ${formatBps(l.houseShareBps)}, in ${kindsText(l.houseKinds)}`,
    `at most ${l.creditsMax.map((max, i) => `${max} ${TIER_NAMES[i]}`).join(", ")} credits a record`,
    "stored, read by nothing until Sprints 25 to 28",
  ].join("; ");
}

/** The roles, each zero for none. */
export function rolesText(r: Roles): string {
  const role = (key: string, none: string) => (key === ZERO ? none : key);
  return [
    `credits authority ${role(r.creditsAuthority, "none (the admin only)")}`,
    `house opener ${role(r.houseOpener, "none")}`,
    `voucher authority ${role(r.voucherAuthority, "none (the admin only)")}`,
    "no instruction acts on a role until Sprints 25 and 27",
  ].join("; ");
}

/** The features of a bitmask by name (section 6.1), and any bit it does not name by number, which the program refuses. */
function featuresText(mask: number): string {
  const named = Object.entries(FEATURES)
    .filter(([, bit]) => (mask & bit) !== 0)
    .map(([name]) => name);
  const known = Object.values(FEATURES).reduce((all, bit) => all | bit, 0);
  const unknown = mask & ~known;
  const extra = unknown === 0 ? [] : [`bits ${unknown >>> 0} (no such feature: the program refuses it)`];
  return [...named, ...extra].join(", ") || "none";
}

/** The switches, read by nothing until Sprint 24. */
export function switchesText(s: Switches): string {
  return `kinds that may open: ${kindsText(s.kindsEnabled)}; features on: ${featuresText(s.featuresEnabled)}; read by nothing until Sprint 24`;
}

/** The eight kind parameters, 0 off; no reader reads them yet. */
export function kindParamsText(k: { slots: readonly bigint[] }): string {
  const set = k.slots.map((v, i) => [i, v] as const).filter(([, v]) => v !== 0n);
  const text = set.length === 0 ? "all off" : set.map(([i, v]) => `slot ${i} ${v}`).join(", ");
  return `${text}; no reader reads them yet`;
}
