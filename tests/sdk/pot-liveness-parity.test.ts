/**
 * Purpose: a race's liveness record at its deadline (QUESTION-FORMATS-SPEC 1.0.5 sections 3.4 and 6.8; Sprint 52 part B, decision 11 of the fix
 *          round): the SDK's `buildCakeRecord({ what: "liveness" })` against the Codama client (bytes), its signed-bytes summary (one
 *          subject, no minute, one read-only proof; refused on a campaign's Cake or another format's), the Cake reader's three masks, and the
 *          mirror of the verdict (`raceVoidNow`) against the binary in LiteSVM at each step of a no-touch race: every subject alive pays "none",
 *          a stale record is `StaleFeed`, a changed exponent `ExponentChanged`, a record never made `MissedWindow` once the grace is over, and a
 *          missing one inside the grace is a wait; a typed guess measured at or below zero is `StaleFeed`. Needs the SBF build.
 *          Filter: `bun test tests/ -t "race liveness in the SDK"`.
 * Version: 0.1.0
 * Sprint:  52 (lane qw, fix round)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner } from "@solana/kit";

import * as R from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import { cakeResolveIx } from "../brot/questions-cake-flow";
import { cakeLive, readCake } from "../brot/questions-cake-read";
import { alive, book, clockAt, openRace } from "../brot/questions-new-kit";
import { send } from "../brot/setup";
import { checkStampBounds } from "../../packages/sdk/src/read/validate/pot-birth-new";
import { raw } from "./pot-open-both";
import { potSlots } from "./pot-pairs";

type Ctx = NonNullable<T.SummaryOptions["context"]>;
const one = (ix: Awaited<ReturnType<typeof T.buildCakeRecord>>, ctx: Ctx = {}) =>
  T.summarizeInstructions([ix], { context: { cluster: "devnet", ...ctx } }).items[0]!;

describe("race liveness in the SDK", () => {
  test("the builder: what 5, one subject, no minute, one proof; the summary says it and trusts only that shape", async () => {
    const who = await generateKeyPairSigner();
    const proof = (await generateKeyPairSigner()).address;
    const at = await potSlots(who.address, 0);
    const ix = await T.buildCakeRecord({
      owner: at.pot,
      pot: true,
      what: "liveness",
      subjects: [1],
      accounts: [proof],
    });
    expect(ix.data?.[0]).toBe(60);
    expect([ix.data?.[1], T.CAKE_RECORD_WHAT.liveness]).toEqual([5, 5]);
    // The Codama client's own bytes: the subjects' mask is a u16 at byte 2, `at` the next eight (zero).
    expect(Array.from(ix.data!.slice(2, 4))).toEqual([2, 0]);
    expect(ix.accounts!.at(-1)!.address).toBe(proof);
    await expect(
      T.buildCakeRecord({ owner: at.pot, pot: true, what: "liveness", subjects: [0, 1], accounts: [proof, proof] }),
    ).rejects.toThrow("exactly one subject");
    await expect(
      T.buildCakeRecord({ owner: at.pot, pot: true, what: "liveness", subjects: [0], accounts: [] }),
    ).rejects.toThrow("one price account");
    await expect(
      T.buildCakeRecord({ owner: at.pot, pot: true, what: "liveness", subjects: [0], accounts: [proof], at: 60n }),
    ).rejects.toThrow("only a touch names a minute");
    const pyth = { source: R.SubjectSource.PythPrice };
    const curve = { source: R.SubjectSource.DbcGraduation };
    const read = (format: R.Format, subjects: object[] = [pyth, pyth]) =>
      ({ cakes: new Map([[at.cake, { format, subjectCount: subjects.length, subjects } as never]]) }) as Ctx;
    expect(one(ix, read(R.Format.Race)).trusted).toBe(true);
    expect(one(ix, read(R.Format.Race)).text).toContain("was alive at the deadline");
    expect(one(ix, read(R.Format.Ranges)).trusted).toBe(false);
    // Sprint 53 (red team L6): trusted only on a Cake the screen read as a race's, for a subject it has whose source is a Pyth price.
    expect(one(ix).trusted).toBe(false);
    expect(one(ix).text).toContain("trusted only on a pot's Cake the screen read");
    expect(one(ix, read(R.Format.Race, [pyth])).trusted).toBe(false); // subject 1 of a Cake of one subject
    expect(one(ix, read(R.Format.Race, [pyth, curve])).trusted).toBe(false); // a subject on a DBC curve
    expect(one(ix, read(R.Format.Race, [curve, pyth])).trusted).toBe(true); // subject 1 is the price
    const nine = await T.buildCakeRecord({
      owner: at.pot,
      pot: true,
      what: "liveness",
      subjects: [9],
      accounts: [proof],
    });
    expect(one(nine, read(R.Format.Race)).trusted).toBe(false); // subject 9 of a Cake of two
    // The sentence says when a late first update voids (no touch decides) and that a percent question's baseline comes first.
    const said = one(ix, read(R.Format.Race)).text;
    expect(said).toContain("when no touch decides the question");
    expect(said).toContain("only after the subject's baseline is recorded");
    expect(said).not.toMatch(/\brace\b/i);
    // A campaign's Cake takes none, and a second account, a writable one or a minute is no liveness record.
    const campaign = await T.buildCakeRecord({ owner: at.pot, what: "liveness", subjects: [0], accounts: [proof] });
    expect(one(campaign).trusted).toBe(false);
    expect(one({ ...ix, accounts: [...ix.accounts!, ix.accounts!.at(-1)!] } as never).trusted).toBe(false);
  });

  test("the mirror of the verdict against the binary, step by step, and the reader's masks", async () => {
    for (const how of ["alive", "stale", "exponent", "missed", "wait"] as const) {
      const { w, at, deadline } = await openRace();
      const grace = BigInt(readCake(w, at.cake).price_grace_secs as number);
      clockAt(w, deadline + 10n);
      const sdk = (now: bigint) => R.raceVoidNow(R.viewCake(raw(w, at.cake)!), now);
      // Nothing recorded: a wait inside the grace, a missed window after it.
      expect([sdk(deadline + 10n), sdk(deadline + grace + 1n)]).toEqual([null, R.VoidReason.MissedWindow]);
      if (how !== "missed") {
        await alive(w, at, 0, "BTC", how === "stale" ? { gap: 90n } : how === "exponent" ? { exponent: -9 } : {});
        if (how !== "wait") await alive(w, at, 1, "SOL");
      }
      const live = R.cakeLiveness(R.viewCake(raw(w, at.cake)!));
      const cake = cakeLive(w, at.cake);
      expect([live.made, live.stale, live.exponentChanged]).toEqual([cake.made, cake.stale, cake.exponentChanged]);
      const closes = book(w, at).closes;
      const when = how === "missed" ? closes + grace : closes;
      clockAt(w, when);
      const expected = sdk(when);
      expect(expected).toEqual(
        {
          alive: null,
          stale: R.VoidReason.StaleFeed,
          exponent: R.VoidReason.ExponentChanged,
          missed: R.VoidReason.MissedWindow,
          wait: null,
        }[how],
      );
      const sent = await send(w, [cakeResolveIx(at.cake, at.pot)]);
      const after = readCake(w, at.cake);
      if (expected === null && how === "wait") {
        expect(sent.ok).toBe(false);
        expect(after.state).toBe(R.CakeState.Open);
      } else if (expected === null) {
        expect([sent.ok, after.state, after.void_reason]).toEqual([true, R.CakeState.Resolved, 0]);
      } else {
        expect([sent.ok, after.state, after.void_reason]).toEqual([true, R.CakeState.Void, expected]);
      }
    }
  });

  test("a typed guess measured at or below zero voids StaleFeed; F9 on a stamp is held to the opening's own Clock", () => {
    const cake = (measure: bigint, recorded = 2) =>
      ({
        format: R.Format.Guess,
        state: R.CakeState.Open,
        recorded,
        records: [{ measure }],
        content: { deadlineAt: 10_000n },
        subjects: [],
        subjectCount: 0,
        reserved: new Uint8Array(107),
        priceGraceSecs: 0,
      }) as never;
    expect([
      R.guessVoidNow(cake(0n)),
      R.guessVoidNow(cake(-5n)),
      R.guessVoidNow(cake(1n)),
      R.guessVoidNow(cake(0n, 0)),
    ]).toEqual([R.VoidReason.StaleFeed, R.VoidReason.StaleFeed, null, null]);
    // Fix round (red team L5, coordinator L7): held to the program's reason PER SOURCE (`guess_measure_readable`, pinned): a price at or below
    // zero is StaleFeed; any other source's zero is a true value (a pool that earned no fees) and only its negative is UnreadableAccount.
    const sourced = (source: R.SubjectSource, measure: bigint) =>
      R.guessVoidNow({
        ...(cake(measure) as object),
        subjects: [{ source }],
        subjectCount: 1,
      } as never);
    const rows = [
      [R.SubjectSource.PythPrice, 0n, R.VoidReason.StaleFeed],
      [R.SubjectSource.PythPrice, -1n, R.VoidReason.StaleFeed],
      [R.SubjectSource.PythPrice, 1n, null],
      [R.SubjectSource.DammV2Fees, 0n, null],
      [R.SubjectSource.DammV2Fees, 7n, null],
      [R.SubjectSource.DammV2Fees, -1n, R.VoidReason.UnreadableAccount],
      [R.SubjectSource.StakePoolSize, 0n, null],
      [R.SubjectSource.StakePoolSize, -1n, R.VoidReason.UnreadableAccount],
    ] as const;
    for (const [source, measure, expected] of rows)
      expect([R.SubjectSource[source], measure, sourced(source, measure)]).toEqual([
        R.SubjectSource[source],
        measure,
        expected,
      ]);
    // An opening 37 s into a minute whose first boundary is 20 s after the minute: refused (the floored opens_at would have accepted it).
    const ask = (first: bigint) => ({ values: [first] }) as never;
    expect(() => checkStampBounds(ask(1_020n), 1_037n)).toThrow("AnswerImpossibleAtBirth");
    expect(() => checkStampBounds(ask(1_038n), 1_037n)).not.toThrow();
  });
});
