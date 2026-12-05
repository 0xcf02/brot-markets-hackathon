/**
 * Purpose: the keeper records and resolves a kind 19 duel on counters (Sprint 55, lane qs; QUESTION-FORMATS-SPEC 1.0.6 sections 3.4 and 6.3;
 *          the house's questions 56 and 62), end to end on LiteSVM with the program's binary and REAL pool bytes (the captured DAMM v2 pool,
 *          edited per pool): the house opens two pools' duel with an operator key (the baselines are read at birth), then only the keeper's
 *          `cakeDuties` runs. Walked: nothing sent before the deadline; at the deadline's own second ONE `cake_record` of every subject lands;
 *          the next run resolves it, YES for the larger growth, the campaign in review; the window's two edges agree with the program's
 *          (a record at deadline - 1 and at deadline + grace is `RecordOutOfWindow`, and at deadline + grace the keeper resolves a void
 *          `MissedWindow` instead of recording); a pool that does not read fails the whole record, alerts once, backs off and the Cake voids
 *          `MissedWindow` with everything back; TEN counters (question 62, five against five) are recorded in one transaction.
 *          Needs target/deploy/brot_markets.so.
 * Version: 0.1.0
 * Sprint:  55 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { CakeState } from "@brot/sdk/read";

import { readCampaign } from "../../../tests/brot/flows";
import * as P from "../../../tests/brot/program";
import { cakeRecordIx, openCake } from "../../../tests/brot/questions-cake-flow";
import { Format, onGrid, Source, type CakeAsk } from "../../../tests/brot/questions-cake-kit";
import { readCake } from "../../../tests/brot/questions-cake-read";
import { addresses, counterWorld, OPERATORS, RAYDIUM_CLMM_DEVNET, setDamm, WSOL } from "../../../tests/brot/questions-counters-kit";
import { setFixture } from "../../../tests/brot/readers";
import { expectError, expectOk, now, send, setTime } from "../../../tests/brot/setup";
import { cakeKeeperOn } from "./kit/cake-keeper";

const GRACE = 300n;
const sends = (k: { chain: { calls: string[] } }) => k.chain.calls.filter((c) => c === "sendTransaction").length;

/** A duel of `n` pools (half in each group), pool `i` counting `1,000 + 100 i` at birth, opened by the house with an operator key. */
async function duel(n = 2) {
  const w = await counterWorld();
  const pools = await addresses(n);
  pools.forEach((pool, i) => setDamm(w, pool, { lpA: 1_000n + BigInt(i) * 100n }));
  const ask: CakeAsk = {
    format: Format.Duel,
    subjects: pools.map((pool, i) => ({ source: Source.DammV2Fees, field: 0, group: i < n / 2 ? 0 : 1, pool })),
    deadlineAt: onGrid(now(w.client) + 7n * P.DAY),
    mint: WSOL,
    operators: OPERATORS,
    orderDesc: 0,
  };
  const o = await openCake(w, ask, "house");
  expectOk(o.sent);
  const grow = (by: bigint[]) => pools.forEach((pool, i) => setDamm(w, pool, { lpA: 1_000n + BigInt(i) * 100n + by[i]! }));
  return { w, pools, ask, o, grow };
}

describe("the keeper records a counter duel's measure and resolves it", () => {
  test("nothing before the deadline; at its own second one record of every subject; the next run resolves YES; the campaign is in review", async () => {
    const { w, ask, o, grow } = await duel();
    const k = await cakeKeeperOn(w);
    expect(readCake(w, o.cake).recorded).toBe(0b0101); // the baselines, at birth
    expect((await k.cycle()).report).toMatchObject({ cakes: 1, recorded: 0, resolved: 0, failed: 0 });
    setTime(w.client, ask.deadlineAt - 1n);
    const early = sends(k);
    expect((await k.cycle()).report.recorded).toBe(0);
    expect(sends(k)).toBe(early); // not one transaction: the window is closed
    grow([500n, 200n]); // group 0 grows more
    setTime(w.client, ask.deadlineAt);
    const [before, mark] = [sends(k), k.chain.calls.length];
    expect((await k.cycle()).report).toMatchObject({ recorded: 1, resolved: 0, failed: 0 });
    expect(sends(k) - before).toBe(1); // one transaction, both subjects
    // What the record cost in RPC calls beyond the cycle's own read of the chain (one `cakeDuties` run on a fresh view).
    const used = k.chain.calls.slice(mark).reduce<Record<string, number>>((m, c) => ({ ...m, [c]: (m[c] ?? 0) + 1 }), {});
    console.log("COUNTER-RECORD-CALLS", JSON.stringify(used));
    expect(readCake(w, o.cake).recorded).toBe(0b1111);
    expect((await k.cycle()).report).toMatchObject({ recorded: 0, resolved: 1 });
    expect(readCake(w, o.cake).state).toBe(CakeState.Resolved);
    expect(readCampaign(w, o.campaign)).toMatchObject({ status: P.Status.InReview, outcome: P.Outcome.Yes });
    expect(k.alerts).toEqual([]);
  });

  test("the smaller growth in group 0 is a NO; a tie is a NO", async () => {
    for (const [by, outcome] of [[[100n, 400n], P.Outcome.No], [[300n, 300n], P.Outcome.No]] as const) {
      const { w, ask, o, grow } = await duel();
      const k = await cakeKeeperOn(w);
      grow([...by]);
      setTime(w.client, ask.deadlineAt + 5n);
      await k.cycle();
      await k.cycle();
      expect(readCampaign(w, o.campaign).outcome).toBe(outcome);
    }
  });
});

describe("the window's edges are the program's", () => {
  test("the program refuses a record at deadline - 1 and at deadline + grace, and takes one at the last second; the keeper's window says the same", async () => {
    for (const [at, ok] of [[-1n, false], [0n, true], [GRACE - 1n, true], [GRACE, false]] as const) {
      const { w, pools, ask, o } = await duel();
      setTime(w.client, ask.deadlineAt + at);
      const sent = await send(w, [cakeRecordIx(o.cake, o.campaign, 1, 0b11, pools)]);
      if (ok) expectOk(sent);
      else expectError(sent, "RecordOutOfWindow");
    }
  });

  test("at deadline + grace the keeper records nothing and resolves: MissedWindow, a house failure, everything back", async () => {
    const { w, ask, o } = await duel();
    const k = await cakeKeeperOn(w);
    setTime(w.client, ask.deadlineAt + GRACE);
    expect((await k.cycle()).report).toMatchObject({ recorded: 0, resolved: 1 });
    expect(readCampaign(w, o.campaign)).toMatchObject({ outcome: P.Outcome.Void, void_reason: P.VoidReason.MissedWindow });
  });
});

describe("a pool that does not read fails the whole record", () => {
  test("one alert, a back-off that holds, no partial record; once the window lapses the Cake voids MissedWindow", async () => {
    const { w, pools, ask, o } = await duel();
    const k = await cakeKeeperOn(w, { stepMs: 30_000 });
    setFixture(w.client, "damm-sol-usdc", { at: pools[1]!, owner: RAYDIUM_CLMM_DEVNET }); // another program's account now
    setTime(w.client, ask.deadlineAt + 5n);
    expect((await k.cycle()).report).toMatchObject({ recorded: 0, failed: 1 });
    expect(k.alerts).toEqual([`cake_grace_ending:${o.cake}:counters:ending`]);
    const sent = sends(k);
    expect((await k.cycle()).report).toMatchObject({ recorded: 0, failed: 0 }); // 30 s later: the 60 s back-off holds
    expect((await k.cycle()).report).toMatchObject({ recorded: 0, failed: 1 }); // 60 s later: the second try, refused again
    expect(k.alerts).toHaveLength(1); // said once
    expect(sends(k)).toBe(sent); // refused in the simulation: nothing was sent, nothing paid
    expect(readCake(w, o.cake).recorded).toBe(0b0101); // all or nothing
    setTime(w.client, ask.deadlineAt + GRACE);
    expect((await k.cycle()).report.resolved).toBe(1);
    expect(readCampaign(w, o.campaign)).toMatchObject({ void_reason: P.VoidReason.MissedWindow });
  });
});

describe("ten counters (question 62) in one transaction", () => {
  test("five against five: the keeper's one record of ten subjects lands and the duel resolves", async () => {
    const { w, ask, o, grow } = await duel(10);
    const k = await cakeKeeperOn(w);
    grow([0n, 0n, 0n, 0n, 90n, 0n, 0n, 0n, 0n, 20n]); // group 0 +90, group 1 +20
    setTime(w.client, ask.deadlineAt + 10n);
    const before = sends(k);
    expect((await k.cycle()).report).toMatchObject({ recorded: 1, failed: 0 });
    expect(sends(k) - before).toBe(1);
    expect(readCake(w, o.cake).recorded).toBe(0b1111_1111_1111_1111_1111);
    expect((await k.cycle()).report.resolved).toBe(1);
    expect(readCampaign(w, o.campaign).outcome).toBe(P.Outcome.Yes);
  });
});
