/**
 * Purpose: the keeper makes an R3 Cake's deadline Clock record (Sprint 56, lane qc; Ronaldo, 2026-12-04: "Keeper, já"; QUESTION-FORMATS-SPEC
 *          1.0.8 section 8.3; questions 107, 108, 112 and 121), end to end on LiteSVM with the program's binary: the house opens the question
 *          with `LedgerRules` and its programs, then only the keeper's `cakeDuties` runs and the poster posts. Walked: nothing before the
 *          deadline and its 5 s margin; at deadline + 5 s ONE `cake_record` of every subject (two for a duel) lands with no account; the poster's post is then
 *          accepted over the range the keeper's record fixed, and the next run resolves the question (a NO below the line), never
 *          `MissedWindow`; with NO keeper the same question voids `MissedWindow` and the post is refused; the window's edges are the
 *          program's (a record at the deadline's last second before the counter grace lands, at the grace it is `RecordOutOfWindow`, and the
 *          keeper resolves a void instead); a record someone else made first is left alone; a poster that never posts voids the question
 *          after the price grace, which the keeper resolves. Needs target/deploy/brot_markets.so.
 * Version: 0.2.0 (the fix round: the 5 s margin; 0.1.0)
 * Sprint:  56 (lane qc)
 */
import { describe, expect, test } from "bun:test";
import { CakeState } from "@brot/sdk/read";
import { buildResolveCampaign } from "@brot/sdk/tx";

import { readCampaign } from "../../../tests/brot/flows";
import * as P from "../../../tests/brot/program";
import { cakeRecordIx, cakeResolveIx, later } from "../../../tests/brot/questions-cake-flow";
import { readCake } from "../../../tests/brot/questions-cake-read";
import { addresses } from "../../../tests/brot/questions-counters-kit";
import {
  ask,
  ledgerPostIx,
  ledgerWorld,
  openLedger,
  postOf,
  recordClock,
} from "../../../tests/brot/questions-ledger-kit";
import { expectError, expectOk, now, send } from "../../../tests/brot/setup";
import { cakeKeeperOn } from "./kit/cake-keeper";

const sends = (k: { chain: { calls: string[] } }) => k.chain.calls.filter((c) => c === "sendTransaction").length;
const made = (w: Parameters<typeof readCake>[0], cake: Parameters<typeof readCake>[1]) =>
  readCake(w, cake).records[0].measure_slot !== 0n;

/** The house's question `n` (107 and 108 name two programs), opened; the clock still before its deadline. */
async function started(question: 107 | 108 | 112 | 121 = 112) {
  const { w, poster } = await ledgerWorld();
  const a = ask(question, w, await addresses(2));
  const o = await openLedger(w, a);
  expectOk(o.sent);
  const cake = readCake(w, o.cake);
  const [counter, price] = [BigInt(cake.counter_grace_secs), BigInt(cake.price_grace_secs)];
  return { w, poster, a, o, counter, price };
}
const goTo = (w: Parameters<typeof later>[0], at: bigint) => later(w, at - now(w.client));

describe("the keeper makes the deadline's Clock record of an R3 Cake, and the question resolves", () => {
  test("nothing before the deadline; at deadline + 5 s one record, with no account; the poster posts; the next run resolves a NO", async () => {
    const { w, poster, a, o } = await started(112);
    const k = await cakeKeeperOn(w);
    expect((await k.cycle()).report).toMatchObject({ cakes: 1, recorded: 0, resolved: 0, failed: 0 });
    goTo(w, a.deadlineAt - 1n);
    const early = sends(k);
    expect((await k.cycle()).report.recorded).toBe(0);
    expect(sends(k)).toBe(early); // the window is not open
    goTo(w, a.deadlineAt + 4n);
    expect((await k.cycle()).report.recorded).toBe(0); // the first try waits the price records' 5 s margin
    expect(sends(k)).toBe(early);
    goTo(w, a.deadlineAt + 5n);
    expect(made(w, o.cake)).toBe(false);
    expect((await k.cycle()).report).toMatchObject({ recorded: 1, resolved: 0, failed: 0 });
    expect(sends(k) - early).toBe(1);
    expect(made(w, o.cake)).toBe(true);
    // The record fixed the range's end; a second cycle sends nothing (nothing is missing but the post).
    const after = sends(k);
    expect((await k.cycle()).report).toMatchObject({ recorded: 0, resolved: 0, failed: 0 });
    expect(sends(k)).toBe(after);
    later(w, 1n);
    expectOk(await send(w, [await ledgerPostIx(poster, o.cake, o.campaign, postOf(w, o.cake, [5n, 0n]))]));
    expect((await k.cycle()).report).toMatchObject({ recorded: 0, resolved: 1 });
    expect(readCake(w, o.cake).state).toBe(CakeState.Resolved);
    const campaign = readCampaign(w, o.campaign);
    expect(campaign.outcome).toBe(P.Outcome.No); // 5 under a line of 1,000,000
    expect(campaign.void_reason).not.toBe(P.VoidReason.MissedWindow);
    expect(k.alerts).toEqual([]);
  });

  test("a duel (question 107) is one transaction naming both subjects", async () => {
    const { w, a, o } = await started(107);
    const k = await cakeKeeperOn(w);
    goTo(w, a.deadlineAt + 10n);
    const before = sends(k);
    expect((await k.cycle()).report).toMatchObject({ recorded: 1, failed: 0 });
    expect(sends(k) - before).toBe(1);
    expect(
      readCake(w, o.cake)
        .records.slice(0, 2)
        .map((r: { measure_slot: bigint }) => r.measure_slot !== 0n),
    ).toEqual([true, true]);
  });
});

describe("with no keeper the same question voids MissedWindow", () => {
  test("nobody records: the post is refused, and the resolution is a void, a house failure", async () => {
    const { w, poster, a, o, counter } = await started(112);
    goTo(w, a.deadlineAt + counter);
    expect(made(w, o.cake)).toBe(false);
    // `ledger_post` needs the record: the range it names has no end.
    expectError(
      await send(w, [await ledgerPostIx(poster, o.cake, o.campaign, postOf(w, o.cake, [5n, 0n]))]),
      "LedgerPostOutOfTime",
    );
    expectOk(await send(w, [cakeResolveIx(o.cake, o.campaign)]));
    expectOk(await send(w, [buildResolveCampaign({ campaign: o.campaign, metricAccount: o.cake })]));
    expect(readCampaign(w, o.campaign)).toMatchObject({
      outcome: P.Outcome.Void,
      void_reason: P.VoidReason.MissedWindow,
    });
  });
});

describe("the window's edges are the program's", () => {
  test("the program takes a record at the last second before the grace and refuses it at the grace; so does the keeper's reading", async () => {
    for (const [off, ok] of [
      [-1n, false],
      [0n, true],
      [299n, true],
      [300n, false],
    ] as const) {
      const { w, a, o, counter } = await started(112);
      expect(counter).toBe(300n);
      goTo(w, a.deadlineAt + off);
      const sent = await send(w, [cakeRecordIx(o.cake, o.campaign, 1, 1, [])]);
      if (ok) expectOk(sent);
      else expectError(sent, "RecordOutOfWindow");
    }
  });

  test("the keeper records at the last second of the window and, at the grace itself, records nothing and resolves a void", async () => {
    const last = await started(112);
    const lk = await cakeKeeperOn(last.w);
    goTo(last.w, last.a.deadlineAt + last.counter - 1n);
    expect((await lk.cycle()).report).toMatchObject({ recorded: 1, failed: 0 });
    const gone = await started(112);
    const gk = await cakeKeeperOn(gone.w);
    goTo(gone.w, gone.a.deadlineAt + gone.counter);
    expect((await gk.cycle()).report).toMatchObject({ recorded: 0, resolved: 1 });
    expect(readCampaign(gone.w, gone.o.campaign)).toMatchObject({ void_reason: P.VoidReason.MissedWindow });
  });
});

describe("what is not the keeper's to do is left alone", () => {
  test("a record someone else made first is not sent again; the keeper waits for the post", async () => {
    const { w, a, o } = await started(112);
    const k = await cakeKeeperOn(w);
    expectOk(await recordClock(w, a, o.cake, o.campaign, 10n));
    const before = sends(k);
    expect((await k.cycle()).report).toMatchObject({ recorded: 0, resolved: 0, failed: 0 });
    expect(sends(k)).toBe(before);
  });

  test("a poster that never posts: after the price grace the keeper resolves the void; before it, it waits", async () => {
    const { w, a, o, price } = await started(112);
    const k = await cakeKeeperOn(w);
    goTo(w, a.deadlineAt + 5n);
    expect((await k.cycle()).report.recorded).toBe(1);
    goTo(w, a.deadlineAt + price); // the post's last instant: the grace's end is included
    expect((await k.cycle()).report).toMatchObject({ recorded: 0, resolved: 0 });
    goTo(w, a.deadlineAt + price + 1n);
    expect((await k.cycle()).report).toMatchObject({ resolved: 1 });
    expect(readCampaign(w, o.campaign)).toMatchObject({
      outcome: P.Outcome.Void,
      void_reason: P.VoidReason.MissedWindow,
    });
  });
});
