/**
 * Purpose: kind 19's stage 1 end to end on the binary (Sprint 48, lane qs; QUESTION-FORMATS-SPEC 1.0.4 sections 5.3
 *          and 7.8; Sprint 47's open item), through LiteSVM behind the keeper's in-process RPC: a price duel (53, SOL
 *          against ETH) the keeper records and resolves YES, whose second read through the SDK's `recheck` (over HTTP,
 *          as the standby asks RPC B) matches its Cake; the team contests it; the keeper's stage-1 re-read, with the
 *          four proofs (each baseline before its measure, the first in the proof slot) found among its own posted
 *          accounts or, posted by another wallet, among the accounts the Cake's own `cake_record`s named (the fix
 *          round, red team L2), waits out stage 1's 24 hours (`RereadBeforeTimelock`) and then pays with the result
 *          kept. And a pool Cake (55) the keeper resolves goes straight to stage 2 on its proofless re-read, the team
 *          told. Pyth's posting is the kit's one stand-in. Needs the SBF build (the devnet one).
 * Version: 0.2.0 (Sprint 48's fix round: the proofs another wallet posted; 0.1.0)
 * Sprint:  48 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { ContestStage, ReaderKind, recheck } from "@brot/sdk/read";
import { buildTeamOpenContest } from "@brot/sdk/tx";

import { join, readCampaign } from "../../../tests/brot/flows";
import * as P from "../../../tests/brot/program";
import { later, minuteOf, openCake } from "../../../tests/brot/questions-cake-flow";
import { addressBytes, cakeWorld, Format, onGrid, Source, type CakeAsk } from "../../../tests/brot/questions-cake-kit";
import { capturedTotals, clockInEpoch, E, POOL_A, POOL_B, setPool } from "../../../tests/brot/questions-cake-pools";
import { tallyAll } from "../../../tests/brot/sealed-flows";
import { expectOk, fundedWallet, now, send, setTime } from "../../../tests/brot/setup";
import { cakeSetup } from "../src/cake-setup";
import { readChainView } from "../src/chain";
import { contestTask } from "../src/contest";
import { checkCampaign } from "../src/second-check";
import { cakeKeeperOn } from "./kit/cake-keeper";

const E8 = 100_000_000n;
const PRICES = { "pyth-sol-usd-devnet": [100n * E8, 110n * E8], "pyth-eth-usd-devnet": [3_000n * E8, 3_150n * E8] };

/** The keeper's stage 1 as main.ts wires it: RPC B, its proofs from cake-setup.ts (no Pyth service: none to post). */
function stage1(k: Awaited<ReturnType<typeof cakeKeeperOn>>) {
  const alerts: string[] = [];
  const alerter = { alert: (kind: string, key: string) => alerts.push(`${kind}:${key}`) > 0 };
  const cake = cakeSetup({
    ...{ rpc: k.chain.rpc, payer: k.payer, alerter, log: () => {}, landingFor: () => k.landing },
    ...{ off: true, cluster: "devnet" },
  });
  const deps = { rpcB: k.chain.rpc, alerter, waits: new Map(), failures: new Map(), cakeProofs: cake.cakeProofs };
  Object.assign(deps, { log: () => {} });
  const run = async () => contestTask(deps, k.landing, await readChainView(k.chain.rpc, k.payer.address), true);
  return { run, alerts, cakeProofs: cake.cakeProofs };
}

describe("kind 19's stage 1, end to end on the binary", () => {
  for (const own of [true, false])
    test(`53: resolved, second-read, contested; four proofs ${own ? "of its own" : "another wallet posted"} pay after 24 hours`, async () => {
      await duel53(own);
    });

  test("55: a pool Cake's re-read carries no proof and goes straight to stage 2; the team is told", async () => {
    await pool55();
  });
});

/** 53, the proofs posted by the keeper (`own`) or by another wallet (found through the Cake's `cake_record`s). */
async function duel53(own: boolean) {
  const w = await cakeWorld();
  const ask: CakeAsk = {
    format: Format.Duel,
    subjects: [
      { source: Source.PythPrice, group: 0, feed: "SOL" },
      { source: Source.PythPrice, group: 1, feed: "ETH" },
    ],
    deadlineAt: onGrid(now(w.client) + 7n * P.DAY),
    orderDesc: 0,
  };
  const o = await openCake(w, ask);
  expectOk(o.sent);
  const baker = await fundedWallet(w);
  expectOk(await join(w, baker, o.campaign, { side: P.Side.Yes, amount: P.SOL }));
  const opens = minuteOf(now(w.client));
  const k = await cakeKeeperOn(w, { prices: PRICES as never, what: (at) => (at === opens ? 0 : 1), own });
  later(w, 10n);
  expect((await k.cycle()).report.recorded).toBe(2);
  setTime(w.client, ask.deadlineAt + 30n);
  expect((await k.cycle()).report.recorded).toBe(2);
  expect((await k.cycle()).report.resolved).toBe(1);
  expect(readCampaign(w, o.campaign)).toMatchObject({ outcome: P.Outcome.Yes, observed_value: 1n });

  // The standby's second read: the SDK's `recheck` through a URL, as RPC B answers it.
  const server = Bun.serve({
    ...{ hostname: "127.0.0.1", port: 0 },
    fetch: async (request) => Response.json(await k.chain.transport({ payload: await request.json() })),
  });
  try {
    const deps = { rpcB: k.chain.rpc, recheck: (at: string) => recheck(at, `http://127.0.0.1:${server.port}`) };
    expect(await checkCampaign(ReaderKind.CakeAnswer, o.campaign, deps)).toMatchObject({ match: true });
  } finally {
    server.stop(true);
  }

  await tallyAll(w, o.campaign, [baker.address]);
  const open = { teamMember: w.team, campaign: o.campaign, stage: ContestStage.Stage1 as const };
  expectOk(await send(w, [await buildTeamOpenContest(open)]));
  const s = stage1(k);
  const before = k.chain.calls.length;
  expect(await s.cakeProofs(o.cake, false)).toHaveLength(4);
  expect(k.chain.calls.slice(before).includes("getTransaction")).toBe(!own); // the second source, only when needed
  expect(await s.run()).toMatchObject({ simulated: 1, waiting: 1, sent: 0 });
  setTime(w.client, (readCampaign(w, o.campaign).contest_ends_at as bigint) + 1n);
  expect(await s.run()).toMatchObject({ simulated: 1, differs: 0, sent: 1, refused: 0 });
  const c = readCampaign(w, o.campaign);
  expect([c.status, c.outcome, c.observed_value]).toEqual([P.Status.Settling, P.Outcome.Yes, 1n]);
  expect(s.alerts).toEqual([]);
}

/** 55: a pool Cake, resolved, contested, re-read with no proof. */
async function pool55() {
  const w = await cakeWorld();
  const T = now(w.client) - 40_000n;
  const [A, B] = [capturedTotals(POOL_A), capturedTotals(POOL_B)];
  clockInEpoch(w, E, 100_000n, T);
  setPool(w, POOL_A, E, A.total, A.supply);
  setPool(w, POOL_B, E, B.total, B.supply);
  const aFirst = Buffer.compare(Buffer.from(addressBytes(POOL_A.at)), Buffer.from(addressBytes(POOL_B.at))) < 0;
  const order = aFirst ? [POOL_A, POOL_B] : [POOL_B, POOL_A];
  const subjects = order.map((p, group) => ({ source: Source.StakePoolYield, group, pool: p.at }));
  const ask = {
    format: Format.Duel,
    subjects,
    deadlineAt: onGrid(T + 650_000n),
    epochStart: E + 1n,
    epochEnd: E + 3n,
  };
  const o = await openCake(w, { ...ask, orderDesc: 0 });
  expectOk(o.sent);
  const k = await cakeKeeperOn(w);
  for (const [epoch, grow] of [
    [E + 1n, 1n],
    [E + 3n, 2n],
  ] as const) {
    clockInEpoch(w, epoch, 10n, T);
    setPool(w, order[0]!, epoch, capturedTotals(order[0]!).total * grow, capturedTotals(order[0]!).supply);
    setPool(w, order[1]!, epoch, capturedTotals(order[1]!).total, capturedTotals(order[1]!).supply);
    expect((await k.cycle()).report.recorded).toBe(2);
  }
  expect((await k.cycle()).report.resolved).toBe(1);
  const open = { teamMember: w.team, campaign: o.campaign, stage: ContestStage.Stage1 as const };
  expectOk(await send(w, [await buildTeamOpenContest(open)]));
  const s = stage1(k);
  expect(await s.cakeProofs(o.cake, true)).toEqual([]);
  expect(await s.run()).toMatchObject({ simulated: 1, differs: 1, sent: 1 });
  const c = readCampaign(w, o.campaign);
  expect([c.status, c.contest_stage, c.outcome]).toEqual([P.Status.Contested, ContestStage.Stage2, P.Outcome.Yes]);
  expect(s.alerts).toEqual([`contest_reread_differs:${o.campaign}`]);
}
