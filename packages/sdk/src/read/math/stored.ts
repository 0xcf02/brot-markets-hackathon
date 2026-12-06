/**
 * Purpose: what a campaign owes, read from its stored account alone, for the screens that follow a payout (Sprint
 *          12): the pot rule `settle_entry` pays an entry by, what `settle_prize` returns to whoever opened, the
 *          creator share's status (`settle_creator_share`), and what an entry would be paid were the campaign
 *          finalized now on a given verdict (the snapshot's own input). Mirrors pot_rule in
 *          settlement/settle_entry.rs, opener_return and prize_return in settlement/collect_fee/amount.rs, the
 *          due check of settlement/settle_creator_share.rs, and input_of in settlement/snapshot.rs.
 * Version: 0.1.7 (Sprint 57: the optional read mode of the void class, for the services; 0.1.6, Sprint 45: a void's class read with the campaign, P-1's byte included; 0.1.5, Sprint 43: the
 *          pool-price kind's two automatic voids; 0.1.4, Sprint 35's fix round: a house-failure void returns the
 *          opening fee with no entry too; 0.1.3, Sprint 26: the added prizes' pot parts in the snapshot's input; 0.1.2,
 *          Sprint 27: an entry's voucher principal, which a refund sends to the fee vault; 0.1.1, Sprint 25: a house
 *          campaign's share computed like any other, and never its creator's)
 * Sprint:  12 (site: my entries and campaign states); 25; 26; 27; 43; 45
 *
 * Nothing here decides money: the program does. These functions say on screen what it will do, from the same
 * stored fields, and tests/sdk/stored.test.ts checks each against the program's own payouts in LiteSVM. A void's
 * class is `campaign_void_class`'s (./campaign-void.ts) on the build of the `cluster` a caller names, devnet's when it
 * names none (the mainnet build never writes P-1's byte, so that reading is the mainnet build's answer too).
 */
import type { Campaign, Entry } from "../../idl/generated/accounts";
import { Origin, Outcome, SettleMode, Side, VoidReason } from "../../idl/generated/types";
import type { Cluster } from "../clusters";
import type { ReadMode } from "../clusters-read";
import { refuse } from "../errors";
import { campaignVoidClass } from "./campaign-void";
import { toU64 } from "./integers";
import { entryPayout, type EntryAmounts, type EntryPayout, type PotRule } from "./settle";
import { snapshot, type Snapshot, type Verdict } from "./snapshot";

/** `first_baker` before the first join: the zero address. */
const NO_BAKER = "11111111111111111111111111111111";

/** No entry ever landed in the pot (`no_entry`): `first_baker` is set by the first join and never otherwise. */
export const noEntryEver = (c: Pick<Campaign, "firstBaker">): boolean => c.firstBaker === NO_BAKER;

/** The stored pot rule of a finalized campaign (`pot_rule`): the winning side is NO only on a NO outcome. */
export function potRuleOf(c: Campaign): PotRule {
  if (c.settleMode === SettleMode.Unset) refuse("NotFinalized");
  return {
    mode: c.settleMode,
    winning: c.outcome === Outcome.No ? Side.No : Side.Yes,
    winningTotal: c.winningTotal,
    distributable: c.distributable,
    oneSidedFeeBps: c.oneSidedFeeBps,
  };
}

/** An entry's amounts as `settle_entry` reads them, its voucher principal included (Sprint 27). */
export const amountsOf = (e: Entry): EntryAmounts => ({
  yes: e.amountYes,
  no: e.amountNo,
  lateYes: e.lateYes,
  lateNo: e.lateNo,
  voucherYes: e.voucherYes,
  voucherNo: e.voucherNo,
  lateVoucherYes: e.lateVoucherYes,
  lateVoucherNo: e.lateVoucherNo,
});

/** What `settle_entry` pays `entry` from the pot of finalized campaign `c` (the Entry's rent comes back besides). */
export const entryOwed = (c: Campaign, entry: Entry): EntryPayout =>
  entryPayout(potRuleOf(c), amountsOf(entry), entry.isFirst);

/** What `settle_prize` returns to whoever opened (`prize_return`): nothing in a `Split`, whose prize is inside the
 * winners' pot; otherwise the prize, and the opening fee too on a house-failure void, entries or none (Sprint 35), the
 * class read with the campaign (Sprint 45: `opener_return`'s gated call of `campaign_void_class`). */
export function prizeReturnOf(c: Campaign, cluster?: Cluster, mode?: ReadMode): { prize: bigint; openingFee: bigint } {
  if (c.settleMode === SettleMode.Unset) refuse("NotFinalized");
  if (c.settleMode === SettleMode.Split) return { prize: 0n, openingFee: 0n };
  const houseVoid = c.settleMode === SettleMode.Refund && campaignVoidClass(c, cluster, mode) === "HouseFailure";
  return { prize: c.prizeLamports, openingFee: houseVoid ? c.openingFeeLamports : 0n };
}

/**
 * The creator share of a campaign, as `settle_creator_share` sees it: `none` (a house campaign, whose share is Brot's
 * at `collect_fee`; a mode other than `Split`, a zero share, or not finalized yet), `due` (not sent yet), `reserved` (a
 * credit that would have left the creator's empty wallet below the rent-exempt minimum, kept in the vault; the creator
 * claims it), or `paid`.
 */
export type CreatorShareStatus =
  | { status: "none" }
  | { status: "due"; amount: bigint }
  | { status: "reserved"; amount: bigint }
  | { status: "paid"; amount: bigint };

export function creatorShareStatus(c: Campaign): CreatorShareStatus {
  // Sprint 25 (I12′): a house campaign's share is never its creator's; `collect_fee` takes it for Brot.
  const house = c.origin === Origin.House;
  if (house || c.settleMode !== SettleMode.Split || c.creatorShare === 0n) return { status: "none" };
  if (!c.creatorShareSettled) return { status: "due", amount: c.creatorShare };
  if (c.creatorShareReserved > 0n) return { status: "reserved", amount: c.creatorShareReserved };
  return { status: "paid", amount: c.creatorShare };
}

/** The verdict a stored outcome gives the snapshot (`verdict`, its class `snapshot_class`'s); `null` while unresolved. */
export function storedVerdict(c: Campaign, cluster?: Cluster, mode?: ReadMode): Verdict | null {
  switch (c.outcome) {
    case Outcome.Yes:
      return { kind: "Yes" };
    case Outcome.No:
      return { kind: "No" };
    case Outcome.Void: {
      const voidClass = campaignVoidClass(c, cluster, mode);
      return voidClass ? { kind: "Void", voidClass } : null;
    }
    default:
      return null;
  }
}

/** The snapshot finalize would take of `c` on `verdict`, from the stored totals without their late parts (`input_of`). */
export function snapshotOf(c: Campaign, verdict: Verdict): Snapshot {
  return snapshot({
    verdict,
    yesTotal: toU64(c.poolYes - c.lateYes),
    noTotal: toU64(c.poolNo - c.lateNo),
    lateYes: c.lateYes,
    lateNo: c.lateNo,
    prize: c.prizeLamports,
    openingFee: c.openingFeeLamports,
    sponsorPrize: c.sponsorPrizeLamports,
    feeBps: c.feeBps,
    oneSidedFeeBps: c.oneSidedFeeBps,
    creatorShareBps: c.creatorShareBps,
    // Since Sprint 25 every share is computed at the rate copied at opening, a house campaign's included (Brot's, at
    // `collect_fee`): `input_of` in settlement/snapshot.rs.
    creatorIsTeam: false,
  });
}

/**
 * What `entry` would be paid were `c` finalized now on `verdict`: an estimate while the pot can still move, exact
 * once the outcome is recorded and the totals are final. `first_baker` is the entry's own flag.
 */
export function entryIfFinalized(c: Campaign, entry: Entry, verdict: Verdict): EntryPayout {
  const snap = snapshotOf(c, verdict);
  const rule: PotRule = {
    mode: snap.mode,
    winning: verdict.kind === "No" ? Side.No : Side.Yes,
    winningTotal: snap.winningTotal,
    distributable: snap.distributable,
    oneSidedFeeBps: c.oneSidedFeeBps,
  };
  return entryPayout(rule, amountsOf(entry), entry.isFirst);
}

/** Every void reason the program writes, by who writes it: `resolve_campaign` (automatic) or a team key. */
export const AUTOMATIC_VOIDS: readonly VoidReason[] = [
  VoidReason.MissedWindow,
  VoidReason.UnreadableAccount,
  VoidReason.StaleFeed,
  // Sprint 43: the pool-price reader's two silences, which only `resolve_campaign` records.
  VoidReason.PoolTooQuiet,
  VoidReason.PoolSwapsDisabled,
];
