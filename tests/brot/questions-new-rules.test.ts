/**
 * Purpose: the rules of Sprint 51's four formats that the first build left without a test (fix round, coordinator M6): F9's late
 *          joins come back whole at the tally; the pause stops joins and not the touch (`what` 3) or the crossing (`what` 4), so
 *          a pause can never change who wins; F10 and F11 void on a baseline at or below zero (an outside cause), on a stale
 *          measure and on another exponent (the house's failures). Needs the SBF build. Filter: `bun test tests/ -t "new rules"`.
 * Version: 0.1.0
 * Sprint:  51 (fix round)
 */
import { buildPauseEntries } from "@brot/sdk/tx";
import { describe, expect, test } from "bun:test";

import * as P from "./program";
import { cakeRecordIx, cakeResolveIx, proofsAt } from "./questions-cake-flow";
import { readCake } from "./questions-cake-read";
import { clockAt as clockAtWhen, E0 } from "./questions-clock-kit";
import { clockAt, closeOut, openRace, purse, resolveAtClose, touch } from "./questions-new-kit";
import { joinPot } from "./questions-pot-flow";
import { ask, E8, FIXTURE, openPot, PotFormat, potWorld, readPot } from "./questions-pot-kit";
import { recordAll } from "./questions-pot-records";
import { crossAt, opened as openedWhen, resolved } from "./questions-when-kit";
import { expectError, expectOk, fundedWallet, send, setPriceAccount, setTime } from "./setup";
import { USD, usdcBaker } from "./usdc-support";

const HUNDRED = [100n * E8, 100n * E8, 100n * E8];
const FORMATS = (1 << 2) | (1 << PotFormat.HowMany) | (1 << PotFormat.Ranking);

describe("new rules: F9's late joins", () => {
  for (const usdc of [false, true]) {
    test(`a join inside the crossing's narrow interval comes back whole at the tally (${usdc ? "USDC" : "SOL"})`, async () => {
      const o = await openedWhen({ usdc });
      const unit = usdc ? 10n * USD : P.SOL;
      const bakers = [];
      for (let i = 0; i < 3; i++) bakers.push(usdc ? await usdcBaker(o.w) : await fundedWallet(o.w, 1_000n));
      const [winner, late, early] = bakers as [(typeof bakers)[0], (typeof bakers)[0], (typeof bakers)[0]];
      const starts = [] as bigint[];
      for (const b of bakers) starts.push(await purse(o.w, usdc, b.address));
      expectOk(await joinPot(o.w, winner, o.at, 1, 2n * unit));
      expectOk(await joinPot(o.w, early, o.at, 0, unit));
      // The crossing is read at u, three slots past N: its narrow interval is [u - 3, u]. Slot N - 1 is not locked yet.
      const u = o.t + 100_000n;
      clockAtWhen(o.w, { slot: o.slot - 1n, epoch: E0, unix: u - 2n, start: o.s0 });
      setPriceAccount(o.w.client, P.SOL_USD_ACCOUNT, "pyth-sol-usd-devnet", {
        publishTime: u - 7n,
        postedSlot: o.slot - 1n,
      });
      expectOk(await joinPot(o.w, late, o.at, 0, 5n * unit));
      expectOk(await crossAt(o, o.slot + 3n, u));
      expect(readCake(o.w, o.at.cake).info_at).toBe(u - 3n);
      expect((await resolved(o)).winners).toBe(0b0010);
      await closeOut(o.w, o.at, bakers, usdc);
      const ends = [] as bigint[];
      for (const b of bakers) ends.push(await purse(o.w, usdc, b.address));
      // The late loser is whole again; the early loser lost its stake; the winner gained.
      expect(ends[1]).toBe(starts[1]!);
      expect(ends[2]! < starts[2]!).toBe(true);
      expect(ends[0]! > starts[0]!).toBe(true);
    });
  }
});

describe("new rules: the pause", () => {
  test("a pause stops joins and not a race's touch: the winner is the same", async () => {
    const r = await openRace();
    const { w, at, opens } = r;
    const baker = await fundedWallet(w, 100n);
    expectOk(await joinPot(w, baker, at, 1, P.SOL, { live: r.live }));
    expectOk(await send(w, [await buildPauseEntries({ teamMember: w.team })]));
    expectError(await joinPot(w, baker, at, 0, P.SOL, { live: r.live }), "JoinWhilePaused");
    const t = opens + 1_200n;
    clockAt(w, t + 30n);
    expectOk(await touch(w, at, 1, "SOL", t, 141n * E8));
    expectOk(await resolveAtClose(w, at));
    expect([readCake(w, at.cake).winners, readCake(w, at.cake).event_at]).toEqual([0b010, t]);
  });

  test("a pause stops joins and not F9's Clock crossing", async () => {
    const o = await openedWhen();
    const baker = await fundedWallet(o.w, 100n);
    expectOk(await joinPot(o.w, baker, o.at, 1, P.SOL));
    expectOk(await send(o.w, [await buildPauseEntries({ teamMember: o.w.team })]));
    expectError(await joinPot(o.w, baker, o.at, 0, P.SOL), "JoinWhilePaused");
    expectOk(await crossAt(o, o.slot + 3n, o.t + 100_000n));
    expect((await resolved(o)).winners).toBe(0b0010);
  });
});

describe("new rules: F10 and F11 voids", () => {
  const open = async (format: "count" | "rank") => {
    const w = await potWorld({ formats: FORMATS });
    const count = format === "count";
    const a = ask(w, {
      format: count ? PotFormat.HowMany : PotFormat.Ranking,
      answerCount: count ? 3 : 6,
      ...(count ? { values: [1n, 2n, 0n, 0n, 0n, 0n, 0n, 0n] } : {}),
    });
    const at = await openPot(w, a, "paid");
    expectOk(at.sent);
    expectOk(await fundedWallet(w, 10n).then((b) => joinPot(w, b, at, 0, P.SOL)));
    return { w, at };
  };
  const measure = async (o: Awaited<ReturnType<typeof open>>, o2: { gap?: bigint; exponent?: number }) => {
    const deadline = readPot(o.w, o.at.pot).deadline_at as bigint;
    setTime(o.w.client, deadline + 30n);
    const prices = (["BTC", "SOL", "ETH"] as const).map((f) => [FIXTURE[f], 100n * E8] as [string, bigint]);
    const proofs = await proofsAt(o.w, deadline, prices, o2.gap, o2.exponent);
    expectOk(await send(o.w, [cakeRecordIx(o.at.cake, o.at.pot, 1, 0b111, proofs)]));
    expectOk(await send(o.w, [cakeResolveIx(o.at.cake, o.at.pot)]));
    const cake = readCake(o.w, o.at.cake);
    return [cake.state, cake.void_reason];
  };

  for (const format of ["count", "rank"] as const) {
    test(`${format}: a baseline at or below zero is no change to measure (UnreadableAccount, an outside cause)`, async () => {
      const o = await open(format);
      expectOk((await recordAll(o.w, o.at, 0, [0n, 100n * E8, 100n * E8])).sent);
      expect(await measure(o, {})).toEqual([2, P.VoidReason.UnreadableAccount]);
    });

    test(`${format}: a stale measure, and a measure in another exponent, void as the house's failure`, async () => {
      const stale = await open(format);
      expectOk((await recordAll(stale.w, stale.at, 0, HUNDRED)).sent);
      expect(await measure(stale, { gap: 61n })).toEqual([2, P.VoidReason.StaleFeed]);
      const odd = await open(format);
      expectOk((await recordAll(odd.w, odd.at, 0, HUNDRED)).sent);
      expect(await measure(odd, { exponent: -9 })).toEqual([2, P.VoidReason.ExponentChanged]);
    });
  }
});
