/**
 * Purpose: what the summary says for the config's sections (Sprint 23, V5-PROGRAM-SPEC section 3.2): every value an
 *          admin signs in `admin_initialize_config`, `admin_set_creation_params` and the six section setters, in words,
 *          so the admin sees the whole section the call replaces.
 * Version: 0.0.7 (Sprint 44: the kinds by `ReaderKind`'s names, the devnet build's and the retired one said; 0.0.6,
 *          Sprint 43: the eighth kind's name; the kind parameters' words in ./summary-kind-params.ts;
 *          0.0.5, 2026-10-26: what Sprint 25 made act, and `max_open_campaigns` an alert threshold, no limit;
 *          0.0.4, Sprint 24: the tiers, the schedule, the switches and the minimum entry in US$ are read by every
 *          opening; 0.0.3, Sprint 23's scaffold: the credits ceiling, and the features by name)
 * Sprint:  23 (v5 foundations; `paramsText` moved here from ./summary-other.ts); 24; 43
 *
 * Since Sprint 24 every opening reads the tier it names, the schedule, the switches and the minimum entry in US$;
 * since Sprint 25 the house share and kinds, the credits ceiling, the CREDITS and HOUSE features and two roles act;
 * since Sprint 43 the pool-price kind reads kind parameters 0 to 4 (./summary-kind-params.ts).
 * The rest of the limits, the voucher authority, `min_entry_lamports` and, since 2026-10-26,
 * `max_open_campaigns` (the keeper's alert threshold) are read by no rule: the texts say so, so no admin believes a
 * value acts that does not, or that one does not act that does.
 */
import { bytesToHex, type Bytes } from "../read/bytes";
import { clusterKnowsKind, clusterReadsKind, RETIRED_KINDS, type Cluster } from "../read/clusters";
import { FEATURES, ReaderKind, SECTION_LIMITS } from "../read/constants";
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

/**
 * The kinds of a bitmask, one bit per `ReaderKind` (enums/kind.rs), by name. Sprint 44: the builds differ
 * (read/clusters.ts), so a bit only the devnet build accepts says so, the retired kind says no build opens it, and a
 * bit past every kind is named by number, which the program refuses.
 */
function kindsText(mask: number, cluster?: Cluster): string {
  const names: string[] = [];
  for (let bit = 0; bit < 32; bit++) {
    if (!((mask >>> bit) & 1)) continue;
    const name = ReaderKind[bit] as string | undefined;
    if (name === undefined) names.push(`kind ${bit} (no such kind: the program refuses it)`);
    else if (RETIRED_KINDS.includes(bit)) names.push(`${name} (retired: no build opens it)`);
    else if (cluster === "devnet" && !clusterReadsKind("devnet", bit))
      names.push(`${name} (no reader in this build yet: it does not open)`);
    else if (cluster !== "devnet" && !clusterKnowsKind("mainnet", bit))
      names.push(`${name} (the devnet build's: the mainnet program refuses it)`);
    else names.push(name);
  }
  return names.length === 0 ? "none" : names.join(", ");
}

/** Every creation parameter, in words. */
export function paramsText(p: Params): string {
  return [
    `Brot's fee ${formatBps(p.feeBps)} of the losing side`,
    `a one-sided pot's fee ${formatBps(p.oneSidedFeeBps)}`,
    `the keeper's alert at ${p.maxOpenCampaigns} open campaigns, no limit on-chain`,
    `SOL/USD feed ${bytesToHex(p.solUsdFeedId).slice(0, 8)}…`,
    `prices at most ${p.maxPriceAge} s old, confidence within ${formatBps(p.maxPriceConfBps)}`,
    `campaign readings at most ${p.campaignMaxAge} s old`,
    `sealed entries from US$${p.sealedFloorUsd} with ${formatBps(p.sealedPrizeBps)} in the pot`,
    `entries from US$${p.minEntryUsd} in SOL at each opening's price`,
    `stored for later sprints: join prices at most ${p.entryPriceMaxAge} s old; read by nothing since Sprint 24: entries from ${formatSol(p.minEntryLamports)} SOL`,
  ].join("; ");
}

/** The tiers offered, in slot order; an opening names one and pays its exact price (Sprint 24). */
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
  return `${offered.join("; ") || "no tier (the program refuses it)"}${count}${hidden}; a paid opening names its tier and pays its exact price`;
}

/** The schedule section, read by every opening after it; a campaign keeps the windows it opened with. */
export function scheduleText(s: Schedule): string {
  const max = s.maxDurationSecs === 0 ? "no maximum" : `at most ${s.maxDurationSecs} s`;
  return [
    `campaigns from ${s.minDurationSecs} s, ${max}`,
    `entries close ${formatBps(s.entryCloseBps)} of the duration before the deadline, at least the smaller of ${s.entryCloseFloorSecs} s and ${formatBps(s.entryCloseShortBps)} of it, at most ${s.entryCloseCapSecs} s`,
    `review window ${s.reviewMultiplier}× the duration, from ${s.reviewMinSecs} s to ${s.reviewMaxSecs} s`,
    `contest stages ${s.contestStage1Secs} s and ${s.contestStage2Secs} s`,
    `question deadlines on a ${s.questionDeadlineGridSecs} s grid`,
    "read by every opening after it; a campaign keeps the windows it opened with",
  ].join("; ");
}

/** The limits section: the house share and kinds and the credits ceiling act since Sprint 25; the rest from 26 to 28. */
export function limitsText(l: Limits, cluster?: Cluster): string {
  return [
    `sponsor prizes US$${l.sponsorMinUsd} to US$${l.sponsorMaxUsd}, at most ${l.maxSponsors} a campaign`,
    `seeder entries US$${l.seederMinUsd} to US$${l.seederMaxUsd}, in the first ${formatBps(l.seederWindowBps)} of the entry window`,
    `Turbo ${formatBps(l.turboSurchargeBps)} on top, Brot's part ${formatBps(l.turboFeeBps)} of the losing side's Turbo`,
    `vouchers valid ${l.voucherValiditySecs} s`,
    `house campaigns' share ${formatBps(l.houseShareBps)}, in ${kindsText(l.houseKinds, cluster)}`,
    `at most ${l.creditsMax.map((max, i) => `${max} ${TIER_NAMES[i]}`).join(", ")} credits a record`,
    "the house share, the house kinds and the credits ceiling act; the sponsor, seeder, Turbo and voucher limits are" +
      " read by nothing until Sprints 26 to 28",
  ].join("; ");
}

/** The Fornada's limits (Sprint 30): a ticket's stake bounds in US$ and the rollover cap. */
export function fornadaLimitsText(f: {
  stakeMinUsd: number;
  stakeMaxUsd: number;
  rolloverCapLamports: bigint;
}): string {
  const cap =
    f.rolloverCapLamports === 0n ? "no rollover cap" : `a rollover cap of ${formatSol(f.rolloverCapLamports)} SOL`;
  return `a ticket from US$${f.stakeMinUsd} to US$${f.stakeMaxUsd}, converted at each Fornada's creation; ${cap}`;
}

/** The roles, each zero for none. */
export function rolesText(r: Roles): string {
  const role = (key: string, none: string) => (key === ZERO ? none : key);
  return [
    `credits authority ${role(r.creditsAuthority, "none (the admin only)")}`,
    `house opener ${role(r.houseOpener, "none")}`,
    `voucher authority ${role(r.voucherAuthority, "none (the admin only)")}`,
    "the credits authority and the house opener act, the voucher authority from Sprint 27; each role in use is no" +
      " other role, no team key and not the admin (RoleOverlap)",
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

/** The switches: the kinds read by every opening after it; CREDITS and HOUSE by their instructions since Sprint 25. */
export function switchesText(s: Switches, cluster?: Cluster): string {
  return `kinds that may open: ${kindsText(s.kindsEnabled, cluster)}, read by every opening after it; features on: ${featuresText(s.featuresEnabled)}; CREDITS and HOUSE act, the others with their instructions`;
}

export { kindParamsText } from "./summary-kind-params";
