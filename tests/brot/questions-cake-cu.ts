/**
 * Purpose: section 13's budgets for kind 19 and the Cake (QUESTION-FORMATS-SPEC 1.0.3): `resolve_campaign` of kind 19
 *          (40k CU), `reread_campaign` with four price proofs (320k CU, at most 1,232 bytes), `cake_record` with one
 *          Pyth proof (80k CU), `cake_record` with ten counters' line (150k CU) and `cake_resolve` (120k CU for ten
 *          subjects), both also at this build's largest shape, seven pool sizes (`shape.rs`, decision 15), and
 *          `cake_create` (`pot_open`'s 220k CU) on two prices and on seven pool sizes; each a world brought to the
 *          instruction to measure. scripts/measure-cu.ts prints them and ./questions-cake-cu.test.ts holds them under
 *          their lines, with the transactions' sizes.
 * Version: 0.2.0 (Sprint 47's fix round: the largest shape, seven pool sizes, coordinator L-2)
 * Sprint:  47 (the Cake and kind 19)
 */
import { AccountRole, type Address, type Instruction } from "@solana/kit";

import { ContestStage } from "@brot/sdk/read";
import { buildRereadCampaign, buildResolveCampaign, buildTeamOpenContest } from "@brot/sdk/tx";

import { join, readCampaign } from "./flows";
import * as P from "./program";
import { cakeRecordIx, cakeResolveIx, minuteOf, openCake, proofsAt } from "./questions-cake-flow";
import { cakeCreateIx, cakeWorld, Format, onGrid, Source, type CakeAsk } from "./questions-cake-kit";
import { capturedTotals, clockInEpoch, E, morePools, POOL_A, poolWorld, setPool } from "./questions-cake-pools";
import { tallyAll } from "./sealed-flows";
import { expectOk, fundedWallet, now, send, setTime, type World } from "./setup";

/** Section 13's lines. */
export const CAKE_BUDGETS = {
  "resolve_campaign (kind 19)": 40_000,
  "reread_campaign (kind 19, four price proofs)": 320_000,
  "cake_record (one Pyth proof)": 80_000,
  "cake_record (two Pyth proofs)": 150_000,
  "cake_record (seven pools)": 150_000,
  "cake_resolve (two price subjects)": 120_000,
  "cake_resolve (seven pool sizes)": 120_000,
  "cake_create (two price subjects)": 220_000,
  "cake_create (seven pool sizes)": 220_000,
} as const;

/** F2 on seven pool sizes, this build's largest shape, opened in E; its records made up to `upTo` (0, 1 or 2). */
async function sevenPools(upTo: number) {
  const { w, T, ask } = await poolWorld();
  const pools = await morePools(w, 7, E);
  const sizes = ask(
    pools.map((p) => ({ source: Source.StakePoolSize, pool: p.at })),
    { format: Format.OverUnder, line: 1n },
  );
  const o = await openCake(w, sizes);
  expectOk(o.sent);
  const at = pools.map((p) => p.at);
  const { total, supply } = capturedTotals(POOL_A);
  const epochOf = (epoch: bigint) => {
    clockInEpoch(w, epoch, 10n, T);
    for (const p of pools) setPool(w, p, epoch, total, supply);
  };
  epochOf(E + 1n);
  if (upTo >= 1) expectOk(await send(w, [cakeRecordIx(o.cake, o.campaign, 0, 0x7f, at)]));
  if (upTo >= 2) {
    epochOf(E + 3n);
    expectOk(await send(w, [cakeRecordIx(o.cake, o.campaign, 1, 0x7f, at)]));
  }
  return { w, o, at, sizes };
}

const E8 = 100_000_000n;
const prices = (sol: bigint, eth: bigint): [string, bigint][] => [
  ["pyth-sol-usd-devnet", sol * E8],
  ["pyth-eth-usd-devnet", eth * E8],
];

async function duel() {
  const w = await cakeWorld();
  const t0 = now(w.client);
  const ask: CakeAsk = {
    format: Format.Duel,
    subjects: [
      { source: Source.PythPrice, group: 0, feed: "SOL" },
      { source: Source.PythPrice, group: 1, feed: "ETH" },
    ],
    deadlineAt: onGrid(t0 + 7n * P.DAY),
  };
  return { w, t0, ask };
}

/** The duel opened, one baker in, and its records made up to `upTo` (0 none, 1 baselines, 2 both). */
async function recorded(upTo: number) {
  const d = await duel();
  const o = await openCake(d.w, d.ask);
  expectOk(o.sent);
  const baker = await fundedWallet(d.w);
  expectOk(await join(d.w, baker, o.campaign, { side: P.Side.Yes, amount: P.SOL }));
  const base = await proofsAt(d.w, minuteOf(d.t0), prices(100n, 3_000n));
  if (upTo >= 1) expectOk(await send(d.w, [cakeRecordIx(o.cake, o.campaign, 0, 0b11, base)]));
  setTime(d.w.client, d.ask.deadlineAt + 5n);
  const meas = await proofsAt(d.w, d.ask.deadlineAt, prices(110n, 3_150n));
  if (upTo >= 2) expectOk(await send(d.w, [cakeRecordIx(o.cake, o.campaign, 1, 0b11, meas)]));
  return { ...d, o, baker, base, meas };
}

type Make = () => Promise<{ w: World; ix: Instruction; extra?: Instruction[] }>;

export const CAKE_CU: Record<keyof typeof CAKE_BUDGETS, Make> = {
  "resolve_campaign (kind 19)": async () => {
    const r = await recorded(2);
    expectOk(await send(r.w, [cakeResolveIx(r.o.cake, r.o.campaign)]));
    return { w: r.w, ix: buildResolveCampaign({ campaign: r.o.campaign, metricAccount: r.o.cake }) };
  },
  "reread_campaign (kind 19, four price proofs)": async () => {
    const r = await recorded(2);
    expectOk(await send(r.w, [cakeResolveIx(r.o.cake, r.o.campaign)]));
    expectOk(await send(r.w, [buildResolveCampaign({ campaign: r.o.campaign, metricAccount: r.o.cake })]));
    await tallyAll(r.w, r.o.campaign, [r.baker.address]);
    const open = { teamMember: r.w.team, campaign: r.o.campaign, stage: ContestStage.Stage1 as const };
    expectOk(await send(r.w, [await buildTeamOpenContest(open)]));
    setTime(r.w.client, (readCampaign(r.w, r.o.campaign).contest_ends_at as bigint) + 1n);
    const proofs = [r.base[0]!, r.meas[0]!, r.base[1]!, r.meas[1]!];
    return { w: r.w, ix: await rereadWith(r.o.campaign, r.o.cake, proofs) };
  },
  "cake_record (one Pyth proof)": async () => {
    const r = await recorded(0);
    setTime(r.w.client, r.t0);
    return { w: r.w, ix: cakeRecordIx(r.o.cake, r.o.campaign, 0, 0b01, [r.base[0]!]) };
  },
  "cake_record (two Pyth proofs)": async () => {
    const r = await recorded(1);
    return { w: r.w, ix: cakeRecordIx(r.o.cake, r.o.campaign, 1, 0b11, r.meas) };
  },
  "cake_record (seven pools)": async () => {
    const s = await sevenPools(0);
    return { w: s.w, ix: cakeRecordIx(s.o.cake, s.o.campaign, 0, 0x7f, s.at) };
  },
  "cake_resolve (two price subjects)": async () => {
    const r = await recorded(2);
    return { w: r.w, ix: cakeResolveIx(r.o.cake, r.o.campaign) };
  },
  "cake_resolve (seven pool sizes)": async () => {
    const s = await sevenPools(2);
    return { w: s.w, ix: cakeResolveIx(s.o.cake, s.o.campaign) };
  },
  "cake_create (two price subjects)": async () => {
    const d = await duel();
    return { w: d.w, ix: await cakeCreateIx(d.w.creator, await P.campaignPda(424_242n), d.ask) };
  },
  "cake_create (seven pool sizes)": async () => {
    const { w, ask } = await poolWorld();
    const pools = await morePools(w, 7, E);
    const sizes = ask(
      pools.map((p) => ({ source: Source.StakePoolSize, pool: p.at })),
      { format: Format.OverUnder, line: 1n },
    );
    return { w, ix: await cakeCreateIx(w.creator, await P.campaignPda(424_243n), sizes) };
  },
};

/** `reread_campaign` with `proofs`: the first in the proof slot, the rest after the six slots. */
export async function rereadWith(campaign: Address, cake: Address, proofs: Address[]): Promise<Instruction> {
  const ix = await buildRereadCampaign({ campaign, metricAccount: cake, proofAccount: proofs[0] });
  const extra = proofs.slice(1).map((address) => ({ address, role: AccountRole.READONLY }));
  return { ...ix, accounts: [...(ix.accounts ?? []), ...extra] };
}
