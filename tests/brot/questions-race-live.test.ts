/**
 * Purpose: a race's liveness record at its deadline (QUESTION-FORMATS-SPEC 1.0.5 sections 3.4 and 6.8; Sprint 52, part B), through the
 *          binary in LiteSVM, in SOL and in USDC: `cake_record` `what` 5 is K8's proof of each price subject's first update at or after
 *          the deadline; a race with no touch pays "none" only when every subject is proven alive, and a Pyth failure there (a first update
 *          more than 60 s late, another exponent, none inside the window) voids it as a technical failure, everything back, the opening
 *          fee included; a race with a touch never reads it. What is impossible: a liveness record that makes a subject win, tie or
 *          count as touched, that moves `book_closes_at` or `info_at`, that voids a race holding a touch, that is refused or replaced so
 *          that a true "none" cannot resolve; a touch refused because one exists; a record on any other Cake. A percent baseline at or
 *          below zero is a technical failure and takes no join. Needs the SBF build. Filter: `bun test tests/ -t "race liveness"`.
 * Version: 0.1.0
 * Sprint:  52 (the typed guess; a race's liveness)
 */
import { describe, expect, test } from "bun:test";

import * as P from "./program";
import { cakeRecordIx, cakeResolveIx, openCake, postPrice, proofsAt } from "./questions-cake-flow";
import { cakeWorld, Format, onGrid, Source } from "./questions-cake-kit";
import { cakeLive, cakeMarks, patchCake, readCake } from "./questions-cake-read";
import { joinPot } from "./questions-pot-flow";
import { ask, E8, FIXTURE, openPot, potWorld, readPot } from "./questions-pot-kit";
import { FEEDS, FORMATS, TARGETS } from "./questions-race-kit";
import {
  alive,
  aliveAll,
  book,
  clockAt,
  closeOut,
  installLive,
  LIVE,
  openRace,
  openRaceOf,
  purse,
  raceAsk,
  recordPrices,
  resolveAtClose,
  touch,
} from "./questions-new-kit";
import { opened as curveRace } from "./questions-new-stamps-kit";
import { as } from "./questions-race-walk-kit";
import { accountData, expectError, expectOk, fundedWallet, now, send } from "./setup";
import { feeVaultTokenPda, tokenBalance } from "./usdc-kit";
import { usdcBaker, USD } from "./usdc-support";

const wallet = (w: Awaited<ReturnType<typeof openRace>>["w"], usdc: boolean) =>
  usdc ? usdcBaker(w) : fundedWallet(w, 1_000n);
const graceOf = (w: Awaited<ReturnType<typeof openRace>>["w"], cake: Parameters<typeof readCake>[1]) =>
  BigInt(readCake(w, cake).price_grace_secs as number);

/** A race on BTC and SOL, absolute or percent, and what the wallets and Brot's fee vault hold before it opens. */
async function opening(usdc: boolean, percent = false) {
  const w = await potWorld({ formats: FORMATS });
  const live = await installLive(w, FEEDS);
  const bakers = [await wallet(w, usdc), await wallet(w, usdc)];
  const wallets = [w.creator, ...bakers];
  const fee = async () => (usdc ? tokenBalance(w, await feeVaultTokenPda(w.mint)) : 0n);
  const before = await Promise.all(wallets.map((x) => purse(w, usdc, x.address)));
  const feeBefore = await fee();
  const a = raceAsk(ask(w).deadlineAt, {
    feeds: FEEDS,
    targets: percent ? [1_000n, 1_000n] : TARGETS,
    percent,
    usdc,
  });
  const at = await openPot(w, a, "paid", percent ? {} : { extra: live });
  expectOk(at.sent);
  const pot = readPot(w, at.pot);
  const back = async () => ({
    wallets: await Promise.all(wallets.map((x) => purse(w, usdc, x.address))),
    fee: await fee(),
  });
  return {
    w,
    at,
    live,
    bakers,
    usdc,
    before,
    feeBefore,
    back,
    opens: pot.opens_at as bigint,
    deadline: pot.deadline_at as bigint,
  };
}

describe("race liveness", () => {
  for (const usdc of [false, true]) {
    const label = usdc ? "USDC" : "SOL";
    const unit = usdc ? 10n * USD : P.SOL;

    test(`a feed that fails at the deadline returns everything, to the unit, the opening fee included (${label})`, async () => {
      for (const how of ["stale", "exponent", "missed", "stale and a wait"] as const) {
        const o = await opening(usdc);
        const { w, at, live, bakers, deadline } = o;
        expectOk(await joinPot(w, bakers[0]!, at, 1, 2n * unit, { live }));
        expectOk(await joinPot(w, bakers[1]!, at, 2, unit, { live }));
        clockAt(w, deadline + 100n);
        if (how === "stale") {
          expectOk(await alive(w, at, 0, "BTC"));
          expectOk(await alive(w, at, 1, "SOL", { gap: 90n }));
        } else if (how === "exponent") {
          expectOk(await alive(w, at, 0, "BTC", { exponent: -9 }));
          expectOk(await alive(w, at, 1, "SOL"));
        } else if (how === "stale and a wait") {
          // BTC nobody has recorded yet, SOL is stale: the void outranks the wait.
          expectOk(await alive(w, at, 1, "SOL", { gap: 61n }));
        }
        // The void waits for the book's close: a true touch could still arrive until then.
        clockAt(w, deadline + 3_599n);
        expectError(await send(w, [cakeResolveIx(at.cake, at.pot)]), "NotResolvableYet");
        clockAt(w, how === "missed" ? deadline + graceOf(w, at.cake) + 1n : deadline + 3_600n);
        expectOk(await send(w, [cakeResolveIx(at.cake, at.pot)]));
        const cake = readCake(w, at.cake);
        const reason =
          how === "exponent"
            ? P.VoidReason.ExponentChanged
            : how === "missed"
              ? P.VoidReason.MissedWindow
              : P.VoidReason.StaleFeed;
        expect([cake.state, cake.void_reason, cake.winners]).toEqual([2, reason, 0]);
        await closeOut(w, at, bakers, usdc);
        const after = await o.back();
        expect(after.wallets).toEqual(o.before);
        expect(after.fee).toBe(o.feeBefore);
      }
    });

    test(`a race whose feeds are all alive pays none, decided at the book's close, and closes to the unit (${label})`, async () => {
      const o = await opening(usdc);
      const { w, at, live, bakers, deadline } = o;
      expectOk(await joinPot(w, bakers[0]!, at, 1, 2n * unit, { live }));
      expectOk(await joinPot(w, bakers[1]!, at, 2, unit, { live }));
      clockAt(w, deadline + 100n);
      expectError(await send(w, [cakeResolveIx(at.cake, at.pot)]), "NotResolvableYet");
      await aliveAll(w, at);
      expectOk(await resolveAtClose(w, at));
      const cake = readCake(w, at.cake);
      expect([cake.state, cake.winners, cake.event_at]).toEqual([1, 0b100, deadline]);
      await closeOut(w, at, bakers, usdc);
    });
  }

  test("the record's shape: anyone sends it, it writes the reserve's masks and nothing else (no recorded bit, no event_at, no info_at, no book)", async () => {
    const { w, at, live, deadline } = await openRace();
    const baker = await fundedWallet(w, 100n);
    expectOk(await joinPot(w, baker, at, 1, P.SOL, { live }));
    clockAt(w, deadline + 10n);
    const stranger = await fundedWallet(w, 10n);
    const before = accountData(w, at.cake).slice();
    const marks = cakeMarks(w, at.cake);
    expect(cakeLive(w, at.cake)).toMatchObject({ made: 0, stale: 0, exponentChanged: 0 });
    expectOk(await send(as(w, stranger), [await aliveIx(w, at, 0, "BTC")]));
    const after = accountData(w, at.cake).slice();
    const diff = [...after.keys()].filter((i) => after[i] !== before[i]);
    // Only byte 8 of the reserve changed: the made mask's bit for subject 0.
    expect(diff).toEqual([2_048 - 107 + 8]);
    expect(cakeLive(w, at.cake)).toMatchObject({ made: 1, stale: 0, exponentChanged: 0 });
    expect(cakeMarks(w, at.cake)).toEqual(marks);
    const cake = readCake(w, at.cake);
    expect([cake.recorded, cake.info_at, cake.event_at, cake.winners]).toEqual([0, 0n, 0n, 0]);
    expect(cake.book_closes_at).toBe(deadline + 3_600n);
    expect(cake.records[0].measure).toBe(0n);
    expect(cake.records[0].event_at).toBe(0n);
    // A stale record marks the stale mask, an exponent change its own, still no other byte.
    expectOk(await alive(w, at, 1, "SOL", { gap: 61n }));
    expect(cakeLive(w, at.cake)).toMatchObject({ made: 0b11, stale: 0b10, exponentChanged: 0 });
    expect(book(w, at).closes).toBe(deadline + 3_600n);
    expect(readCake(w, at.cake).recorded).toBe(0);
  });

  test("its window is the deadline to the deadline plus the grace, both included; each subject once, the first stands", async () => {
    const { w, at, deadline } = await openRace();
    const grace = graceOf(w, at.cake);
    clockAt(w, deadline - 1n);
    expectError(await alive(w, at, 0, "BTC"), "RecordOutOfWindow");
    clockAt(w, deadline);
    expectOk(await alive(w, at, 0, "BTC"));
    // A second one is refused, whoever sends it and whatever it proves (a stale proof cannot replace the first).
    expectError(await alive(w, at, 0, "BTC"), "RecordAlreadyMade");
    expectError(await alive(w, at, 0, "BTC", { gap: 90n }), "RecordAlreadyMade");
    expectError(await alive(w, at, 0, "BTC", { exponent: -9 }), "RecordAlreadyMade");
    expect(cakeLive(w, at.cake)).toMatchObject({ made: 1, stale: 0, exponentChanged: 0 });
    clockAt(w, deadline + grace);
    expectOk(await alive(w, at, 1, "SOL"));
    // One second past the grace nothing can be recorded, and a race nobody recorded lapses by the house's failure.
    const late = await openRace();
    clockAt(late.w, late.deadline + graceOf(late.w, late.at.cake) + 1n);
    expectError(await alive(late.w, late.at, 0, "BTC"), "RecordOutOfWindow");
  });

  test("its refusals: two subjects or none, an at, no proof, a proof that is not the first update, a proof of another feed, an unused subject", async () => {
    const { w, at, deadline } = await openRace();
    clockAt(w, deadline + 10n);
    expectError(await alive(w, at, 0, "BTC", { mask: 0b11 }), "BadInstructionData");
    expectError(await alive(w, at, 0, "BTC", { mask: 0 }), "BadInstructionData");
    expectError(await alive(w, at, 0, "BTC", { mask: 0b100 }), "BadInstructionData");
    expectError(await alive(w, at, 0, "BTC", { at: 60n }), "BadInstructionData");
    // No proof account is the runtime's own `NotEnoughAccountKeys` (a touch's the same: `record_new::proof_given`, X0.9 `record_new_proof`).
    const none = await send(w, [cakeRecordIx(at.cake, at.pot, 5, 1, [], 0n)]);
    expect(none.ok).toBe(false);
    expect(String(none.ok ? "" : none.error)).toContain("NotEnoughAccountKeys");
    // The first update at or after the deadline is unique: a later one (its previous aggregate after the deadline) is no proof.
    const later = await postPrice(w, FIXTURE.BTC, {
      price: LIVE.BTC,
      publishTime: deadline + 30n,
      prev: deadline + 10n,
    });
    expectError(await send(w, [cakeRecordIx(at.cake, at.pot, 5, 1, [later], 0n)]), "RecordProofNotFirst");
    // An update published before the deadline is no proof of it either.
    const early = await postPrice(w, FIXTURE.BTC, { price: LIVE.BTC, publishTime: deadline - 5n, prev: deadline - 6n });
    expectError(await send(w, [cakeRecordIx(at.cake, at.pot, 5, 1, [early], 0n)]), "RecordProofNotFirst");
    // SOL's price account for BTC's subject.
    const other = await postPrice(w, FIXTURE.SOL, { price: LIVE.SOL, publishTime: deadline + 2n, prev: deadline - 1n });
    expect((await send(w, [cakeRecordIx(at.cake, at.pot, 5, 1, [other], 0n)])).ok).toBe(false);
    expect(cakeLive(w, at.cake)).toMatchObject({ made: 0, stale: 0, exponentChanged: 0 });
  });

  test("a percent race's liveness needs the subject's baseline first: the baseline writes the exponent the proof is held to", async () => {
    const r = await openRace({ percent: true });
    clockAt(r.w, r.deadline + 10n);
    expectError(await alive(r.w, r.at, 0, "BTC"), "BaselineNotRecorded");
    expect(cakeLive(r.w, r.at.cake).made).toBe(0);
    // With the baseline made (a late baseline cannot be: its window is the first day) nothing here is refused for it.
    const early = await openRace({ percent: true });
    clockAt(early.w, early.opens + 10n);
    expectOk(await recordPrices(early.w, early.at, 0, [LIVE.BTC, LIVE.SOL], FEEDS));
    clockAt(early.w, early.deadline + 10n);
    expectOk(await alive(early.w, early.at, 0, "BTC"));
    expect(cakeLive(early.w, early.at.cake)).toMatchObject({ made: 1, stale: 0, exponentChanged: 0 });
  });

  test("no other Cake takes it: a kind 19 Cake and F9 are InstructionNotBuilt, a race on curves BadInstructionData, a resolved race CakeNotOpen", async () => {
    // Kind 19.
    const k = await cakeWorld();
    const ask19 = {
      format: Format.Duel,
      subjects: [
        { source: Source.PythPrice, group: 0, feed: "SOL" as const },
        { source: Source.PythPrice, group: 1, feed: "ETH" as const },
      ],
      deadlineAt: onGrid(now(k.client) + 7n * P.DAY),
      orderDesc: 0,
      usdc: false,
    };
    const made = await openCake(k, ask19);
    expectOk(made.sent);
    const [p19] = await proofsAt(k, 0n, [[FIXTURE.SOL, LIVE.SOL]]);
    expectError(await send(k, [cakeRecordIx(made.cake, made.campaign, 5, 1, [p19!], 0n)]), "InstructionNotBuilt");
    // F9 on curves, and a race on curves.
    const when = await curveRace("when");
    expectOk(when.at.sent);
    expectError(await send(when.w, [cakeRecordIx(when.at.cake, when.at.pot, 5, 1, [], 0n)]), "InstructionNotBuilt");
    const curves = await curveRace("race");
    expectOk(curves.at.sent);
    clockAt(curves.w, curves.deadline + 10n);
    expectError(
      await send(curves.w, [cakeRecordIx(curves.at.cake, curves.at.pot, 5, 1, [curves.list[0]!], 0n)]),
      "BadInstructionData",
    );
    // A race on curves resolves without any liveness, as before.
    expect(book(curves.w, curves.at).cake.recorded).toBe(0);
    // A resolved Cake takes no record.
    const r = await openRace();
    expectOk(await resolveAtClose(r.w, r.at));
    expectError(await alive(r.w, r.at, 0, "BTC"), "CakeNotOpen");
  });

  test("a liveness record is never a touch: no subject wins, ties or counts as touched, a true touch is taken after it and beats a stale one", async () => {
    const { w, at, opens, deadline } = await openRace();
    clockAt(w, deadline + 10n);
    // BTC stale, SOL alive: nobody touched, the race is void by the failure only after the book closes.
    expectOk(await alive(w, at, 0, "BTC", { gap: 70n }));
    expectOk(await alive(w, at, 1, "SOL"));
    const held = readCake(w, at.cake);
    expect([held.info_at, held.event_at, held.recorded, held.book_closes_at]).toEqual([0n, 0n, 0, deadline + 3_600n]);
    // A true touch of SOL, still inside the book: taken, though liveness exists and BTC's is stale.
    expectOk(await touch(w, at, 1, "SOL", deadline - 120n, 141n * E8));
    const touched = book(w, at);
    expect([touched.info, touched.cake.recorded]).toEqual([deadline - 120n, 0b1000]);
    // The review window (12 hours) after this touch ends later than the deadline plus an hour: the close stays where it was.
    expect(touched.closes).toBe(deadline + 3_600n);
    expectOk(await resolveAtClose(w, at));
    const cake = readCake(w, at.cake);
    // Decided by its book alone: SOL, at its minute; the stale liveness voided nothing and decided nothing.
    expect([cake.state, cake.void_reason, cake.winners, cake.event_at]).toEqual([1, 0, 0b010, deadline - 120n]);
    expect(opens < deadline).toBe(true);
  });

  test("a race decided early resolves at its book's close and pays after its review, without waiting for the deadline or for liveness", async () => {
    const r = await openRace();
    const { w, at, opens, deadline } = r;
    const t = opens + 1_200n;
    clockAt(w, t + 30n);
    expectOk(await touch(w, at, 1, "SOL", t, 141n * E8));
    // No liveness record exists and the deadline is far away: the book's close (the touch's review window) resolves it.
    expectOk(await resolveAtClose(w, at));
    const cake = readCake(w, at.cake);
    expect([cake.state, cake.winners, cake.event_at]).toEqual([1, 0b010, t]);
    expect(now(w.client) < deadline).toBe(true);
    expect(cakeLive(w, at.cake)).toMatchObject({ made: 0 });
  });

  test("a true none race cannot be kept from resolving: any wallet records it, a hostile first call changes nothing, and nothing is refused for it", async () => {
    const { w, at, live, deadline } = await openRace();
    const baker = await fundedWallet(w, 100n);
    expectOk(await joinPot(w, baker, at, 2, P.SOL, { live }));
    clockAt(w, deadline + 5n);
    const hostile = await fundedWallet(w, 10n);
    // The proof of the first update is unique: the hostile wallet records the true one, and every later call is `RecordAlreadyMade`.
    expectOk(await send(as(w, hostile), [await aliveIx(w, at, 0, "BTC")]));
    expectError(await send(as(w, hostile), [await aliveIx(w, at, 0, "BTC", { gap: 80n })]), "RecordAlreadyMade");
    // A later update dressed as the proof (its previous aggregate after the deadline) cannot be put first either.
    const dressed = await postPrice(w, FIXTURE.SOL, {
      price: LIVE.SOL,
      publishTime: deadline + 100n,
      prev: deadline + 99n,
    });
    expectError(
      await send(as(w, hostile), [cakeRecordIx(at.cake, at.pot, 5, 0b10, [dressed], 0n)]),
      "RecordProofNotFirst",
    );
    expectOk(await alive(w, at, 1, "SOL"));
    // A touch is not refused because liveness exists (a touch needs a true one): the true "none" resolves.
    expectOk(await resolveAtClose(w, at));
    expect(readCake(w, at.cake).winners).toBe(0b100);
  });

  test("a percent race's baseline at or below zero is a technical failure, takes no join, and returns everything (SOL and USDC)", async () => {
    for (const usdc of [false, true]) {
      const o = await opening(usdc, true);
      const { w, at, bakers, opens } = o;
      clockAt(w, opens + 10n);
      expectOk(await recordPrices(w, at, 0, [LIVE.BTC, 0n], FEEDS));
      await installLive(w, FEEDS);
      expectError(await joinPot(w, bakers[0]!, at, 1, usdc ? 10n * USD : P.SOL, { live: o.live }), "PriceNonPositive");
      clockAt(w, opens + 700n);
      expectError(await touch(w, at, 1, "SOL", opens + 600n, 132n * E8), "TouchNotReached");
      // Voided at once, as a stale baseline is: StaleFeed, a house failure.
      expectOk(await send(w, [cakeResolveIx(at.cake, at.pot)]));
      const cake = readCake(w, at.cake);
      expect([cake.state, cake.void_reason]).toEqual([2, P.VoidReason.StaleFeed]);
      await closeOut(w, at, [], usdc);
      const after = await o.back();
      expect(after.wallets).toEqual(o.before);
      expect(after.fee).toBe(o.feeBefore);
    }
  });

  test("budgets (section 13): the liveness record is one Pyth proof (under 80,000 CU) and cake_resolve of a four-subject race with no touch is under 120,000 CU", async () => {
    const record: number[] = [];
    const resolve: number[] = [];
    for (let run = 0; run < 6; run++) {
      const { w, at, deadline, feeds } = await openRaceOf(["WBTC", "BTC", "SOL", "ETH"]);
      clockAt(w, deadline + 10n);
      for (let i = 0; i < feeds.length; i++) {
        record.push(Number(expectOk(await alive(w, at, i, feeds[i]!)).computeUnits));
      }
      clockAt(w, deadline + 3_600n);
      resolve.push(Number(expectOk(await send(w, [cakeResolveIx(at.cake, at.pot)])).computeUnits));
    }
    console.log(
      `race liveness: cake_record what 5 ${Math.min(...record)} CU (least of ${record.length}, line 80000), cake_resolve of four subjects with no touch ${Math.min(...resolve)} CU (least of ${resolve.length}, line 120000)`,
    );
    expect(Math.min(...record)).toBeLessThanOrEqual(80_000);
    expect(Math.min(...resolve)).toBeLessThanOrEqual(120_000);
  });

  test("the second lock: a bare measure bit over a zero event_at is no touch: none wins with every feed alive, and a true touch of that subject is taken", async () => {
    // (The program writes no such bit; the Cake is patched to hold the state the delta red team asked about, L2.)
    const bare = async () => {
      const r = await openRace();
      patchCake(r.w, r.at.cake, { recorded: 0b10 });
      return r;
    };
    const none = await bare();
    clockAt(none.w, none.deadline + 10n);
    await aliveAll(none.w, none.at);
    clockAt(none.w, none.deadline + 3_600n);
    expectOk(await send(none.w, [cakeResolveIx(none.at.cake, none.at.pot)]));
    expect([readCake(none.w, none.at.cake).state, readCake(none.w, none.at.cake).winners]).toEqual([1, 0b100]);
    const real = await bare();
    clockAt(real.w, real.opens + 700n);
    expectOk(await touch(real.w, real.at, 0, "BTC", real.opens + 600n, 100_001n * E8));
    expectOk(await resolveAtClose(real.w, real.at));
    const cake = readCake(real.w, real.at.cake);
    expect([cake.winners, cake.event_at]).toEqual([0b001, real.opens + 600n]);
  });
});

/** The `cake_record` instruction of a liveness record, for a test that sends it from another fee payer. */
async function aliveIx(
  w: Awaited<ReturnType<typeof openRace>>["w"],
  at: Awaited<ReturnType<typeof openRace>>["at"],
  i: number,
  feed: "BTC" | "SOL",
  o: { gap?: bigint; exponent?: number } = {},
) {
  const deadline = readPot(w, at.pot).deadline_at as bigint;
  const [proof] = await proofsAt(w, deadline, [[FIXTURE[feed], LIVE[feed]]], o.gap ?? 2n, o.exponent);
  return cakeRecordIx(at.cake, at.pot, 5, 1 << i, [proof!], 0n);
}
