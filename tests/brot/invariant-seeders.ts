/**
 * Purpose: the randomized test's seeder entry (V5-PROGRAM-SPEC 1.0.4 section 5.6, Sprint 27), with its expected
 *          refusal and balance changes in the program's order (join_core.rs, then seeder_join_campaign.rs), and what
 *          every join records in US$ (section 5.8): `usdOf` computes it with the SDK's mirror from the SOL/USD account
 *          and the clock the join lands on, checks the join's event against it and hands the model the value its
 *          `Join` must hold until the tally closes it (I21, invariant-voucher-checks.ts). A user or voucher join takes
 *          the last price with PRICE_FALLBACK, or none with PRICE_MISSING; a seeder or sealed entry the checked mid.
 * Version: 0.1.0
 * Sprint:  27 (seeders, USD at entry and vouchers)
 */
import { DEFAULT_LIMITS, DEFAULT_PARAMS, openingLamports, readConfig } from "./flows";
import { fallbackValue, strictValue, type Valued } from "./entry-price";
import {
  clock,
  expectFields,
  OPENING_PRICE,
  refreshBase,
  refreshSol,
  type Harness,
  type Plan,
} from "./invariant-harness";
import type { Rng } from "./invariant-harness";
import { sumOf, type ModelCampaign, type StoredUsd } from "./invariant-model";
import { takingFirst } from "./invariant-voucher-draw";
import * as I27 from "./instructions-27";
import type { BrotErrorName } from "./errors";
import * as P from "./program";
import { balance, setPriceAccount, type Event } from "./setup";

export type SeederQuirk = "none" | "range" | "stale" | "under" | "version";
export type SeederOp = { k: "seederJoin"; c: number; baker: number; side: 0 | 1; usd: bigint; quirk: SeederQuirk };

/**
 * The USD value a join of `amount` records now (strict: a seeder's or a sealed entry's checked mid), the check of its
 * event, the value the model keeps for its `Join`, and the trace's name for a priced-by-fallback or missing one.
 */
export function usdOf(h: Harness, amount: bigint, source: number, strict = false) {
  const want: Valued = strict ? strictValue(h.w, amount) : fallbackValue(h.w, amount);
  const stored: StoredUsd = { flags: source | want.priceFlags, usd: want.usdMicros, publish: want.pricePublishTime };
  const verify = (e: Event) =>
    expectFields(e, {
      flags: [stored.flags],
      usd_micros: [stored.usd, "usdMicros"],
      price_publish_time: [stored.publish, "pricePublishTime"],
    });
  const price = want.priceFlags & P.JOIN_FLAG.PriceMissing ? "missing" : want.priceFlags ? "fallback" : null;
  return { verify, stored, price };
}

/** The refusals every join shares, in the program's order (join_core.rs): not open, entries closed, the pause. */
export function joinRefusal(h: Harness, c: ModelCampaign, t: bigint): BrotErrorName | undefined {
  if (c.phase !== "Open") return "CampaignNotOpen";
  if (t >= c.entriesCloseAt) return "EntriesClosed";
  return h.paused ? "JoinWhilePaused" : undefined;
}

/** The end of a campaign's seeder window, the first half of its entry window as its opening wrote it. */
const seederUntil = (c: ModelCampaign) =>
  c.opensAt + ((c.entriesCloseAt - c.opensAt) * BigInt(DEFAULT_LIMITS.seeder_window_bps)) / 10_000n;

/** A seeder's entry of US$`usd`, charged at the SOL/USD price; a quirk the program refuses on a share of them. */
export async function planSeederJoin(h: Harness, op: SeederOp): Promise<Plan> {
  const c = h.camps[op.c];
  const seeder = h.bakers[op.baker];
  const { campaign, vault } = h.addrs[op.c];
  const t = clock(h);
  const mine = c.joins.filter((j) => j.baker === seeder.address);
  const cost = openingLamports(op.usd, OPENING_PRICE, -8);
  const spent = cost + (mine.length === 0 ? h.rent.entry : 0n) + h.rent.join;
  if (balance(h.w, seeder.address) < spent + P.SOL) {
    return { ixs: [], deltas: new Map(), label: "seederJoin-unfunded", apply: () => undefined };
  }
  refreshBase(h.w);
  const age = op.quirk === "stale" ? BigInt(DEFAULT_PARAMS.max_price_age) + 1n : 5n;
  setPriceAccount(h.w.client, P.SOL_USD_ACCOUNT, "pyth-sol-usd-devnet", { publishTime: t - age });
  const version = Number((await readConfig(h.w)).params_version);
  const ix = await I27.seederJoinIx(seeder, campaign, P.BTC_USD_ACCOUNT, {
    side: op.side,
    usd: op.quirk === "range" ? DEFAULT_LIMITS.seeder_min_usd - 1n : op.usd,
    maxLamports: op.quirk === "under" ? cost - 1n : cost,
    expectedEntryTotal: sumOf(mine),
    expectedParamsVersion: version + (op.quirk === "version" ? 1 : 0),
    joinIndex: mine.length,
  });
  // After the join's own rules: the rules' version, the range, the window, the price, the bound.
  const order: [boolean, BrotErrorName][] = [
    [op.quirk === "version", "CreationParamsChanged"],
    [op.quirk === "range", "SeederAmountOutOfRange"],
    [t >= seederUntil(c), "SeederWindowClosed"],
    [op.quirk === "stale", "SolUsdStale"],
    [op.quirk === "under", "SeederAboveMaxLamports"],
  ];
  const error = joinRefusal(h, c, t) ?? order.find(([hit]) => hit)?.[1];
  const address = await P.joinPda(campaign, seeder.address, mine.length);
  const usd = usdOf(h, cost, P.JOIN_FLAG.Seeder, true);
  return {
    ixs: [ix],
    error,
    deltas: new Map<string, bigint>([
      [vault, cost],
      [seeder.address, -spent],
    ]),
    after: () => refreshSol(h.w),
    events: ["EntryAdded"],
    verify: ([added]) => {
      expectFields(added, { baker: [seeder.address], amount: [cost] });
      usd.verify(added);
    },
    apply: () => {
      c.seq += 1n;
      const join = { baker: seeder.address, side: op.side, amount: cost, at: t, address, seeder: true as const };
      c.joins.push({ ...join, usd: usd.stored });
    },
  };
}

/** A seeder's entry on a share of the join draws, most inside a seeder window; half carry a quirk the program refuses. */
export function drawSeederJoin(h: Harness, r: Rng, pool: readonly number[], baker: number): SeederOp {
  const quirk = r.pick(["none", "none", "none", "none", "range", "stale", "under", "version"] as const);
  const side = r.next() < 0.5 ? 0 : 1;
  const t = clock(h);
  const seeding = pool.filter((i) => h.camps[i].phase === "Open" && t < seederUntil(h.camps[i]));
  const c = seeding.length > 0 && r.next() < 0.6 ? r.pick(seeding) : takingFirst(h, r, pool);
  return { k: "seederJoin", c, baker, side, usd: r.big(500n, 1_500n), quirk };
}
