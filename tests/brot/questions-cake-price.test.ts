/**
 * Purpose: questions 53 and 54 on kind 19 (QUESTION-FORMATS-SPEC 1.0.3 sections 4.1, 5.2, 6.3 and 7.10), F3 price
 *          duels by % change, through the binary in LiteSVM, in SOL and in USDC: `cake_create` and a paid opening in
 *          one transaction, two bakers, both baselines at the opening's minute and both measures at the deadline (K8's
 *          proofs), `cake_resolve`, `resolve_campaign`, the snapshot, every settlement to the close, and `cake_release`
 *          returning the Cake's rent to its payer. Question 53 (SOL against ETH) on devnet's price bytes. Question 54
 *          (BONK against WIF) stays a test on captured mainnet bytes, through VP and the verdict on the host
 *          (programs/brot-markets/tests/values_cake_bounds.rs): the devnet build names only the feeds Brot records,
 *          and refuses BONK and WIF (`FeedNotOnList`, ./questions-cake-guards.test.ts) [FD 2026-11-24; ORCH
 *          2026-11-24, decision 16]. Needs the SBF build (the devnet one). Filter: `bun test tests/ -t "kind 19 price
 *          duel"`.
 * Version: 0.1.1 (Sprint 47's fix round: 54 leaves LiteSVM for the host, decision 16; deadlines on the grid)
 * Sprint:  47 (the Cake and kind 19)
 */
import { describe, expect, test } from "bun:test";

import { buildResolveCampaign } from "@brot/sdk/tx";

import { readCampaign } from "./flows";
import * as P from "./program";
import {
  cakeRecordIx,
  cakeReleaseIx,
  cakeResolveIx,
  laterSlot,
  minuteOf,
  openCake,
  proofsAt,
} from "./questions-cake-flow";
import { CakeState, cakeWorld, Format, onGrid, Source, type CakeAsk } from "./questions-cake-kit";
import { bake, settleAll } from "./questions-clock-settle";
import { readCake } from "./questions-cake-read";
import { accountData, balance, expectOk, now, send, setTime } from "./setup";

const WEEK = 7n * P.DAY;
const E8 = 100_000_000n;

type Duel = {
  name: string;
  /** Group 0 and group 1 (group 0's feed id the lower), their fixtures, and whether YES is group 0 rising more. */
  a: { feed: "SOL"; fixture: string; from: bigint; to: bigint };
  b: { feed: "ETH"; fixture: string; from: bigint; to: bigint };
  orderDesc: number;
  outcome: number;
};

async function run(d: Duel, usdc: boolean) {
  const w = await cakeWorld();
  const t0 = now(w.client);
  const ask: CakeAsk = {
    format: Format.Duel,
    subjects: [
      { source: Source.PythPrice, group: 0, feed: d.a.feed },
      { source: Source.PythPrice, group: 1, feed: d.b.feed },
    ],
    deadlineAt: onGrid(t0 + WEEK),
    orderDesc: d.orderDesc,
    usdc,
  };
  const o = await openCake(w, ask);
  expectOk(o.sent);
  const c0 = readCampaign(w, o.campaign);
  expect([c0.kind, c0.metric_account]).toEqual([19, o.cake]);
  // P-1 (section 7.10): kind 19 always writes 1.
  expect(accountData(w, o.campaign)[765]).toBe(1);
  const { bakers, stake, spent } = await bake(w, o.campaign, usdc);

  const opens = minuteOf(t0);
  const baselines = await proofsAt(w, opens, [
    [d.a.fixture, d.a.from],
    [d.b.fixture, d.b.from],
  ]);
  expectOk(await send(w, [cakeRecordIx(o.cake, o.campaign, 0, 0b11, baselines)]));
  setTime(w.client, ask.deadlineAt + 30n);
  const measures = await proofsAt(w, ask.deadlineAt, [
    [d.a.fixture, d.a.to],
    [d.b.fixture, d.b.to],
  ]);
  expectOk(await send(w, [cakeRecordIx(o.cake, o.campaign, 1, 0b11, measures)]));
  expectOk(await send(w, [cakeResolveIx(o.cake, o.campaign)]));
  const cake = readCake(w, o.cake);
  expect(cake.state).toBe(CakeState.Resolved);
  expect(cake.winners).toBe(d.outcome === P.Outcome.Yes ? 1 : 2);
  expectOk(await send(w, [buildResolveCampaign({ campaign: o.campaign, metricAccount: o.cake })]));
  const c = readCampaign(w, o.campaign);
  expect([c.outcome, c.void_reason, c.observed_value, c.publish_time]).toEqual([
    d.outcome,
    P.VoidReason.None,
    BigInt(cake.winners),
    0n,
  ]);

  const settled = await settleAll(w, o.campaign, bakers);
  expect(settled.gone).toBe(true);
  const [winner, loser] = d.outcome === P.Outcome.Yes ? [0, 1] : [1, 0];
  const rent = (i: number) => spent[i]! - stake;
  expect(settled.paid[loser]).toBe(rent(loser));
  expect(settled.paid[winner]! - rent(winner) > stake).toBe(true);

  // The campaign closed: anyone releases the Cake, its rent to its payer, the creator.
  laterSlot(w);
  const before = balance(w, w.creator.address);
  const rentOfCake = balance(w, o.cake);
  expectOk(await send(w, [cakeReleaseIx(o.cake, o.campaign, w.creator.address)]));
  expect(balance(w, w.creator.address) - before).toBe(rentOfCake);
  expect(w.client.svm.getAccount(o.cake).exists).toBe(false);
}

const duels: Duel[] = [
  {
    name: "53, SOL rises 10% and ETH 5%: SOL rises more, YES",
    a: { feed: "SOL", fixture: "pyth-sol-usd-devnet", from: 100n * E8, to: 110n * E8 },
    b: { feed: "ETH", fixture: "pyth-eth-usd-devnet", from: 3_000n * E8, to: 3_150n * E8 },
    orderDesc: 0,
    outcome: P.Outcome.Yes,
  },
  {
    name: "53, both rise 5%: a tie is NO (FD C-3)",
    a: { feed: "SOL", fixture: "pyth-sol-usd-devnet", from: 100n * E8, to: 105n * E8 },
    b: { feed: "ETH", fixture: "pyth-eth-usd-devnet", from: 3_000n * E8, to: 3_150n * E8 },
    orderDesc: 0,
    outcome: P.Outcome.No,
  },
];

describe("kind 19 price duel (question 53; 54 on the host)", () => {
  for (const d of duels) {
    for (const usdc of [false, true]) {
      test(`${d.name}, ${usdc ? "USDC" : "SOL"}: opens, resolves, settles and releases its Cake`, async () => {
        await run(d, usdc);
      });
    }
  }
});
