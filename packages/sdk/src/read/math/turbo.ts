/**
 * Purpose: the Turbo pool's math (V5-PROGRAM-SPEC 1.0.5 section 5.7): a join's surcharge and its rules, the Turbo
 *          snapshot finalize stores, what one entry's Turbo returns under each settle mode, what `settle_entry` pays a
 *          stored entry's Turbo, and a live estimate of the Turbo's return from the pool totals. Mirrors
 *          programs/brot-markets/src/math/turbo.rs, `turbo_of` in instructions/entries/join_rules.rs and
 *          instructions/settlement/turbo.rs.
 * Version: 0.0.2 (Sprint 28's review: the estimate takes the entry's own surcharge from its amount)
 * Sprint:  28 (the Turbo pool)
 *
 * The Turbo is kept apart from the main pot: no tie zone, viability rule or one-sided fee reads it. In a Split Brot
 * keeps `floor(T_L × turbo_fee_bps ÷ 10,000)` of the losing side's on-time Turbo, and each winning Turbo entry gets
 * `floor((T_W + T_L − fee) × t ÷ T_W)`, never less than its own Turbo; with no Turbo winner the losing Turbo entries
 * share `T_L − fee`; OneSided and a Refund return every Turbo whole; late Turbo comes back whole in every mode.
 */
import type { Campaign, Entry } from "../../idl/generated/accounts";
import { Outcome, SettleMode, Side } from "../../idl/generated/types";
import { FEATURES } from "../constants-v5";
import { refuse } from "../errors";
import { argU16, argU64, toU64 } from "./integers";
import { bpsFloor, mulDivFloor } from "./rounding";

/** A join's Turbo surcharge on `amount` at the campaign's copied rate, rounded down (`surcharge`). */
export function turboSurcharge(amount: bigint, turboSurchargeBps: number): bigint {
  return bpsFloor(argU64(amount, "amount"), argU16(turboSurchargeBps, "turboSurchargeBps"));
}

/**
 * The Turbo a join pays on top of `amount` (`turbo_of`): 0 when the baker signs `maxTurboLamports` 0; otherwise, in the
 * program's order, the TURBO switch (`FeatureDisabled`), the surcharge never zero (`TurboTooSmall`) and never above
 * the signed bound (`TurboAboveMaxLamports`).
 */
export function turboOf(maxTurboLamports: bigint, amount: bigint, turboSurchargeBps: number, features: number): bigint {
  if (argU64(maxTurboLamports, "maxTurboLamports") === 0n) return 0n;
  if ((features & FEATURES.turbo) === 0) refuse("FeatureDisabled");
  const turbo = turboSurcharge(amount, turboSurchargeBps);
  if (turbo === 0n) refuse("TurboTooSmall");
  if (turbo > maxTurboLamports) refuse("TurboAboveMaxLamports");
  return turbo;
}

/** The Turbo snapshot: `T_W`, `T_L`, Brot's Turbo fee and what the paid Turbo entries share (zero outside a Split). */
export type TurboSnapshot = { winning: bigint; losing: bigint; fee: bigint; distributable: bigint };

/** One entry's Turbo per side and the late part of each (`EntryTurbo`). */
export type EntryTurbo = { yes: bigint; no: bigint; lateYes: bigint; lateNo: bigint };

/** The Turbo snapshot of a campaign settled in `mode` (`turbo_snapshot`). `BadAccountData` for an unset mode. */
export function turboSnapshot(mode: SettleMode, winning: bigint, losing: bigint, turboFeeBps: number): TurboSnapshot {
  [winning, losing].forEach((value) => argU64(value, "amount"));
  argU16(turboFeeBps, "turboFeeBps");
  switch (mode) {
    case SettleMode.Split: {
      const fee = bpsFloor(losing, turboFeeBps);
      return { winning, losing, fee, distributable: toU64(winning + toU64(losing - fee)) };
    }
    case SettleMode.OneSided:
    case SettleMode.Refund:
      return { winning, losing, fee: 0n, distributable: 0n };
    default:
      return refuse("BadAccountData");
  }
}

/** `floor(distributable × t ÷ total)`; `t` above `total` is `MathOverflow` (`pro_rata`). */
const proRata = (t: bigint, distributable: bigint, total: bigint) =>
  t > total ? refuse("MathOverflow") : mulDivFloor(t, distributable, total);

/** What one entry's Turbo returns under `mode` (`entry_turbo`). `winning` is ignored outside a Split. */
export function entryTurbo(mode: SettleMode, winning: Side, snap: TurboSnapshot, entry: EntryTurbo): bigint {
  [entry.yes, entry.no, entry.lateYes, entry.lateNo, snap.distributable].forEach((value) => argU64(value, "amount"));
  switch (mode) {
    case SettleMode.OneSided:
    case SettleMode.Refund:
      return toU64(entry.yes + entry.no);
    case SettleMode.Split: {
      const yes = toU64(entry.yes - entry.lateYes);
      const no = toU64(entry.no - entry.lateNo);
      const [won, lost] = winning === Side.Yes ? [yes, no] : [no, yes];
      const share =
        snap.winning > 0n
          ? proRata(won, snap.distributable, snap.winning)
          : snap.losing > 0n
            ? proRata(lost, snap.distributable, snap.losing)
            : 0n;
      return toU64(share + toU64(entry.lateYes + entry.lateNo));
    }
    default:
      return refuse("BadAccountData");
  }
}

/** `[T_W, T_L]` of a stored campaign: each side's Turbo less its late part, the outcome's side first; 0 on a void. */
export function turboSidesOf(c: Campaign): [bigint, bigint] {
  const yes = c.turboYes - c.lateTurboYes;
  const no = c.turboNo - c.lateTurboNo;
  if (yes < 0n || no < 0n) refuse("SnapshotInconsistent");
  if (c.outcome === Outcome.Yes) return [yes, no];
  if (c.outcome === Outcome.No) return [no, yes];
  return [0n, 0n];
}

/** An entry's Turbo as `settle_entry` reads it. */
export const turboOfEntry = (e: Entry): EntryTurbo => ({
  yes: e.turboYes,
  no: e.turboNo,
  lateYes: e.lateTurboYes,
  lateNo: e.lateTurboNo,
});

/** What `settle_entry` pays `entry`'s Turbo from finalized campaign `c`, with its payout, to the baker (`settle_turbo`). */
export function turboOwed(c: Campaign, entry: Entry): bigint {
  if (c.settleMode === SettleMode.Unset) refuse("NotFinalized");
  const [winning, losing] = turboSidesOf(c);
  const snap = { winning, losing, fee: c.turboFee, distributable: c.turboDistributable };
  return entryTurbo(c.settleMode, c.outcome === Outcome.No ? Side.No : Side.Yes, snap, turboOfEntry(entry));
}

/** The campaign's totals a Turbo estimate reads: the pools and the Turbo per side, and the copied rates. */
export type TurboPools = {
  poolYes: bigint;
  poolNo: bigint;
  turboYes: bigint;
  turboNo: bigint;
  turboSurchargeBps: number;
  turboFeeBps: number;
};

/**
 * A live estimate of what a new entry of `amount` on `side` gets back of its Turbo: `turbo`, its surcharge at the
 * campaign's copied rate, and what it returns if its side wins and if it loses, from the pool totals as they stand
 * with this entry and its Turbo added, as the campaign would settle now. With no entry on the other side the pot would
 * be one-sided and every Turbo comes back whole.
 *
 * It is an estimate, and it does NOT apply the main pot's viability rule [PROP]: a split whose losing side is too small
 * to pay its fees settles one-sided, where every Turbo comes back whole, but this estimate still shows that pot as a
 * split. The pools also move until entries close.
 */
export function turboReturnEstimate(
  pools: TurboPools,
  side: Side,
  amount: bigint,
): { turbo: bigint; ifWins: bigint; ifLoses: bigint } {
  [pools.poolYes, pools.poolNo, pools.turboYes, pools.turboNo, amount].forEach((v) => argU64(v, "amount"));
  const turbo = turboSurcharge(amount, pools.turboSurchargeBps);
  const [mine, theirs] = side === Side.Yes ? [pools.turboYes, pools.turboNo] : [pools.turboNo, pools.turboYes];
  const otherPool = side === Side.Yes ? pools.poolNo : pools.poolYes;
  if (otherPool === 0n || turbo === 0n) return { turbo, ifWins: turbo, ifLoses: turbo };
  const mineAfter = toU64(mine + turbo);
  const entry: EntryTurbo =
    side === Side.Yes
      ? { yes: turbo, no: 0n, lateYes: 0n, lateNo: 0n }
      : { yes: 0n, no: turbo, lateYes: 0n, lateNo: 0n };
  const other = side === Side.Yes ? Side.No : Side.Yes;
  const wins = turboSnapshot(SettleMode.Split, mineAfter, theirs, pools.turboFeeBps);
  const loses = turboSnapshot(SettleMode.Split, theirs, mineAfter, pools.turboFeeBps);
  return {
    turbo,
    ifWins: entryTurbo(SettleMode.Split, side, wins, entry),
    ifLoses: entryTurbo(SettleMode.Split, other, loses, entry),
  };
}
