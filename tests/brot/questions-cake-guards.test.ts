/**
 * Purpose: the fix round's refusals of a kind 19 opening and record on prices (QUESTION-FORMATS-SPEC 1.0.3 sections
 *          3.1, 3.2, 4.1, 5.3 and 6.3), through the binary in LiteSVM, each with its own error: a deadline off the
 *          question grid; a devnet feed Brot does not record (question 54's BONK and WIF, and the seven others) and an
 *          index past the list; a target; a Cake of another currency or another deadline than its opening's; a Cake no
 *          longer open at its opening; subjects of two sources; a record naming a moment; and a campaign resolved from
 *          another campaign's Cake, which the metric account refuses first (so `CakeNotAttached` is never reached).
 *          Needs the SBF build (the devnet one). Filter: `bun test tests/ -t "kind 19 guards"`.
 * Version: 0.1.0
 * Sprint:  47 (the fix round: ORCH 2026-11-24, decision 16; coordinator M-2 and M-3, red team M1 and L2)
 */
import { describe, test } from "bun:test";

import { buildResolveCampaign } from "@brot/sdk/tx";

import * as P from "./program";
import { cakeRecordIx, minuteOf, openCake, proofsAt } from "./questions-cake-flow";
import {
  cakeCreateIx,
  CakeState,
  cakeWorld,
  Format,
  onGrid,
  Source,
  type CakeAsk,
  type Subject,
} from "./questions-cake-kit";
import { POOL_A } from "./questions-cake-pools";
import { patchCake } from "./questions-cake-read";
import { expectError, expectOk, now, send, type World } from "./setup";

const WEEK = 7n * P.DAY;
const E8 = 100_000_000n;
const price = (feed: Subject["feed"], group: number): Subject => ({ source: Source.PythPrice, group, feed });
const indexed = (index: number, group: number): Subject => ({ source: Source.PythPrice, group, index });
const duel = (w: World, over: Partial<CakeAsk> = {}): CakeAsk => ({
  format: Format.Duel,
  subjects: [price("SOL", 0), price("ETH", 1)],
  deadlineAt: onGrid(now(w.client) + WEEK),
  ...over,
});

describe("kind 19 guards", () => {
  test("a deadline off the 300 s grid is CakeContentInvalid; a grid step later opens", async () => {
    const w = await cakeWorld();
    const ask = duel(w);
    expectError((await openCake(w, { ...ask, deadlineAt: ask.deadlineAt + 1n })).sent, "CakeContentInvalid");
    expectOk((await openCake(w, { ...ask, deadlineAt: ask.deadlineAt + 300n })).sent);
  });

  test("54 and every devnet feed Brot does not record are FeedNotOnList, past the list too; PYTH opens", async () => {
    const w = await cakeWorld();
    // Question 54, BONK against WIF (WIF's feed id the lower, so group 0): refused on the devnet build.
    const q54 = duel(w, { subjects: [price("WIF", 0), price("BONK", 1)], orderDesc: 1 });
    expectError((await openCake(w, q54)).sent, "FeedNotOnList");
    // BONK alone, JUP, FARTCOIN, INF, JLP, MSOL, SSOL and PUMP, each against SOL; then an index past the 18 feeds.
    for (const index of [6, 8, 10, 11, 13, 14, 15, 16, 18])
      expectError(
        (await openCake(w, duel(w, { subjects: [indexed(index, 0), price("SOL", 1)] }))).sent,
        "FeedNotOnList",
      );
    expectOk((await openCake(w, duel(w, { subjects: [price("PYTH", 0), price("SOL", 1)] }))).sent);
  });

  test("a target in a kind 19 opening is UnusedArgumentNotZero", async () => {
    const w = await cakeWorld();
    expectError((await openCake(w, duel(w), "paid", { target: 1n })).sent, "UnusedArgumentNotZero");
  });

  test("a Cake of another currency or another deadline than its opening's is CakeMismatch", async () => {
    const w = await cakeWorld();
    const ask = duel(w);
    expectError((await openCake(w, { ...ask, usdc: true }, "paid", { cake: ask })).sent, "CakeMismatch");
    const later = { ...ask, deadlineAt: ask.deadlineAt + 300n };
    expectError((await openCake(w, ask, "paid", { cake: later })).sent, "CakeMismatch");
    expectOk((await openCake(w, ask)).sent);
  });

  test("a Cake no longer Open at its opening, in its own slot, is CakeNotFresh", async () => {
    const w = await cakeWorld();
    const ask = duel(w);
    const id = 9_100_001n;
    const campaign = await P.campaignPda(id);
    expectOk(await send(w, [await cakeCreateIx(w.creator, campaign, ask)]));
    patchCake(w, await P.cakePda(campaign), { state: CakeState.Void });
    expectError((await openCake(w, ask, "paid", { id, create: false })).sent, "CakeNotFresh");
  });

  test("subjects of two sources are SubjectsNotComparable", async () => {
    const w = await cakeWorld();
    const pool: Subject = { source: Source.StakePoolYield, group: 1, pool: POOL_A.at };
    expectError((await openCake(w, duel(w, { subjects: [price("SOL", 0), pool] }))).sent, "SubjectsNotComparable");
  });

  test("a record naming a moment is BadInstructionData: no source of this build records at a chosen one", async () => {
    const w = await cakeWorld();
    const t0 = now(w.client);
    const o = await openCake(w, duel(w));
    expectOk(o.sent);
    const prices: [string, bigint][] = [
      ["pyth-sol-usd-devnet", 100n * E8],
      ["pyth-eth-usd-devnet", 3_000n * E8],
    ];
    const base = await proofsAt(w, minuteOf(t0), prices);
    expectError(await send(w, [cakeRecordIx(o.cake, o.campaign, 0, 0b11, base, 1n)]), "BadInstructionData");
    expectOk(await send(w, [cakeRecordIx(o.cake, o.campaign, 0, 0b11, base)]));
  });

  test("a campaign resolved from another campaign's Cake is MetricAccountMismatch, before the Cake is read", async () => {
    const w = await cakeWorld();
    const ask = duel(w);
    const [a, b] = [await openCake(w, ask), await openCake(w, { ...ask, deadlineAt: ask.deadlineAt + 300n })];
    expectOk(a.sent);
    expectOk(b.sent);
    const resolve = buildResolveCampaign({ campaign: a.campaign, metricAccount: b.cake });
    expectError(await send(w, [resolve]), "MetricAccountMismatch");
  });
});
