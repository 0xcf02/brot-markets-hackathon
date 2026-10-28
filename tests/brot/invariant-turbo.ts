/**
 * Purpose: the Turbo pool in the randomized test (V5-PROGRAM-SPEC 1.0.5 sections 5.7 and 8): the model's surcharge on a
 *          join, its Turbo snapshot and what each entry's Turbo returns, written in whole-number steps apart from the
 *          program and the SDK; and the checks: I2′'s Turbo totals in the campaign and each Entry, I16 (the snapshot's
 *          fee and pool, the guarantee that a winning Turbo entry gets back at least its on-time Turbo, the Turbo paid
 *          and the dust, below the entries paid pro rata, I6′), and I8′ for the Turbo's payees.
 * Version: 0.0.2 (Sprint 28's review: the label of a pot one-sided by the viability rule)
 * Sprint:  28 (the Turbo pool)
 *
 * Whether a join takes the Turbo is read from the amount the run already drew (`turboFor`), never from a new draw, so
 * the seeded stream of every earlier operation stays as it was (Sprint 26's rule for the added prizes).
 */
import { earlyJoins, isLate, winningSide, type Join, type ModelCampaign } from "./invariant-model";
import type { Harness } from "./invariant-harness";
import type { ChainView } from "./invariant-view";

/** The limits section's defaults, which every campaign of the run copies at opening. */
export const TURBO_BPS = 500n;
export const TURBO_FEE_BPS = 2_000n;

/** A join's Turbo surcharge, `floor(amount × 5%)`. */
export const surchargeOf = (amount: bigint) => (amount * TURBO_BPS) / 10_000n;

/**
 * The Turbo a join of `amount` signs for, from the amount itself: a third of the joins take it, signed at the exact
 * surcharge; one in thirteen of those signs a bound one lamport short (`TurboAboveMaxLamports`) when `short` is allowed.
 */
export function turboFor(amount: bigint, short = true): { turbo: bigint; bound: bigint } {
  if (amount % 3n !== 0n) return { turbo: 0n, bound: 0n };
  const turbo = surchargeOf(amount);
  return { turbo, bound: short && amount % 13n === 0n ? turbo - 1n : turbo };
}

const turboOf = (j: Join) => j.turbo ?? 0n;
export const turboSum = (joins: Join[]) => joins.reduce((n, j) => n + turboOf(j), 0n);
const turboSide = (joins: Join[], side: 0 | 1) => turboSum(joins.filter((j) => j.side === side));

/** `T_W`, `T_L`, the Turbo fee and what the paid Turbo entries share (zero outside a Split; zero sides on a void). */
export function turboPool(c: ModelCampaign) {
  const none = { winning: 0n, losing: 0n, fee: 0n, distributable: 0n };
  if (!c.snapshot || (c.outcome !== "Yes" && c.outcome !== "No")) return none;
  const early = earlyJoins(c);
  const side = winningSide(c);
  const winning = turboSide(early, side);
  const losing = turboSide(early, side === 0 ? 1 : 0);
  if (c.snapshot.mode !== "Split") return { ...none, winning, losing };
  const fee = (losing * TURBO_FEE_BPS) / 10_000n;
  return { winning, losing, fee, distributable: winning + losing - fee };
}

/** The joins whose Turbo a Split pays pro rata: the winning side's on time, or the losing side's with no winner. */
function paidSide(c: ModelCampaign): 0 | 1 {
  const side = winningSide(c);
  return turboPool(c).winning > 0n ? side : side === 0 ? 1 : 0;
}

/** What `settle_entry` pays one baker's Turbo: its late Turbo whole, and its on-time Turbo by the mode. */
export function turboBack(c: ModelCampaign, baker: string): bigint {
  const mine = c.joins.filter((j) => j.baker === baker);
  if (!c.snapshot) return 0n;
  if (c.snapshot.mode !== "Split") return turboSum(mine);
  const late = turboSum(mine.filter((j) => isLate(c, j.at)));
  const pool = turboPool(c);
  const total = pool.winning > 0n ? pool.winning : pool.losing;
  const t = turboSide(
    mine.filter((j) => !isLate(c, j.at)),
    paidSide(c),
  );
  return late + (total === 0n ? 0n : (t * pool.distributable) / total);
}

/**
 * A settlement's label when it pays Turbo: its mode, `-late` for a late Turbo, `-losers` for a Split with no winner's,
 * `-unviable` for a pot one-sided by the viability rule with on-time Turbo on both sides.
 */
export function turboLabel(c: ModelCampaign, baker: string): string {
  const mode = c.snapshot?.mode ?? "none";
  const late = c.joins.some((j) => j.baker === baker && turboOf(j) > 0n && isLate(c, j.at));
  if (late) return `settle-turbo-${mode}-late`;
  // A pot one-sided by the viability rule (both sides on time), with on-time Turbo on both sides (Sprint 28's review).
  const pool = turboPool(c);
  const unviable = mode === "OneSided" && (c.snapshot?.losing ?? 0n) > 0n && pool.winning > 0n && pool.losing > 0n;
  if (unviable) return "settle-turbo-OneSided-unviable";
  return mode === "Split" && turboPool(c).winning === 0n ? "settle-turbo-Split-losers" : `settle-turbo-${mode}`;
}

/** The Turbo fee `collect_fee` moves with the rest (Split only). */
export const turboFeeOf = (c: ModelCampaign) => turboPool(c).fee;

const turboPaid = (c: ModelCampaign, baker?: string) =>
  c.ledger
    .filter((l) => l.kind === "turbo" && (baker === undefined || l.to === baker))
    .reduce((n, l) => n + l.amount, 0n);

/** The Turbo still in the vault once the fee moved: the rounding dust (or every Turbo not yet paid). */
export const turboDust = (c: ModelCampaign) => turboSum(c.joins) - turboPaid(c) - (c.feeMoved ? turboFeeOf(c) : 0n);

type Check = (c: ModelCampaign, v: ChainView, h: Harness) => string | null;

const differs = (where: string, chain: Record<string, any>, want: Record<string, bigint>) => {
  for (const [field, value] of Object.entries(want))
    if (chain[field] !== value) return `${where} ${field} is ${chain[field]}, the model gives ${value}`;
  return null;
};

/** The YES and NO Turbo of some joins, and their late part once tallied, by the program's field names. */
function turboFields(c: ModelCampaign, joins: Join[]) {
  const late = joins.filter((j) => c.tallied.has(j.baker) && isLate(c, j.at));
  return {
    turbo_yes: turboSide(joins, 0),
    turbo_no: turboSide(joins, 1),
    late_turbo_yes: turboSide(late, 0),
    late_turbo_no: turboSide(late, 1),
  };
}

/** I2′ (section 8): `turbo_yes` and `turbo_no` are the joins' Turbo, in the campaign and each live Entry; the rates. */
const i2t: Check = (c, v) => {
  if (!v.campaign) return null;
  const rates = { turbo_surcharge_bps: Number(TURBO_BPS), turbo_fee_bps: Number(TURBO_FEE_BPS) };
  for (const [field, value] of Object.entries(rates))
    if (Number(v.campaign[field]) !== value) return `the campaign's ${field} is ${v.campaign[field]}`;
  const found = differs("the campaign's", v.campaign, turboFields(c, c.joins));
  if (found) return found;
  for (const [baker, entry] of v.entries) {
    const wrong = differs(
      `${baker}'s Entry`,
      entry,
      turboFields(
        c,
        c.joins.filter((j) => j.baker === baker),
      ),
    );
    if (wrong) return wrong;
  }
  return null;
};

/** I16: the Turbo snapshot, the guarantee to each winner, the Turbo paid, its payees, and the dust (I6′). */
const i16: Check = (c, v) => {
  const pool = turboPool(c);
  for (const l of c.ledger)
    if (l.kind === "turbo" && !c.joins.some((j) => j.baker === l.to)) return `Turbo paid to a stranger ${l.to}`;
  if (v.campaign) {
    const snap: Record<string, bigint> = c.snapshot
      ? { turbo_fee: pool.fee, turbo_distributable: pool.distributable }
      : {};
    const wrong = differs("the campaign's", v.campaign, { ...snap, turbo_paid_out: turboPaid(c) });
    if (wrong) return wrong;
  }
  if (pool.fee * 10_000n > pool.losing * TURBO_FEE_BPS) return `Turbo fee ${pool.fee} above 20% of ${pool.losing}`;
  if (c.snapshot?.mode === "Split" && pool.winning > 0n) {
    if (pool.distributable < pool.winning) return `Turbo pool ${pool.distributable} below T_W ${pool.winning}`;
    for (const baker of c.settled) {
      const own = turboSide(
        earlyJoins(c).filter((j) => j.baker === baker),
        winningSide(c),
      );
      if (turboPaid(c, baker) < own) return `${baker} got ${turboPaid(c, baker)} of Turbo back for ${own}`;
    }
  }
  if (c.closed || c.phase !== "Settled" || !c.feeMoved) return null;
  const dust = turboDust(c);
  if (dust < 0n) return `the Turbo paid ${dust} more than it took in`;
  if (c.snapshot?.mode !== "Split") return dust === 0n ? null : `Turbo dust ${dust} outside Split`;
  const side = paidSide(c);
  const paid = new Set(
    earlyJoins(c)
      .filter((j) => j.side === side && turboOf(j) > 0n)
      .map((j) => j.baker),
  ).size;
  return dust < BigInt(Math.max(1, paid)) ? null : `Turbo dust ${dust} not below ${paid} entries paid pro rata`;
};

export const TURBO_CHECKS: [number, Check][] = [
  [2, i2t],
  [16, i16],
];
