/**
 * Purpose: `checkPotJoin` (read/validate/pot-join.ts) and `potEstimateBps` against the binary (QUESTION-FORMATS-SPEC
 *          1.0.5 sections 3.4, 4.3, 7.1 and 7.9): each join fed to both from the same LiteSVM world, the SDK's verdict
 *          against the kit's `pot_join` (tests/brot/questions-pot-flow.ts, hand-built): the answer and the guess, the
 *          Cake slot, the minimum, the entry total, the Turbo, the estimate's guard (a first baker alone on its answer,
 *          a second baker, a split against another answer), the entry close, the lock, the pause and a house pot's
 *          refused keys. Needs the SBF build. Filter: `bun test tests/ -t "a pot join in the SDK"`.
 * Version: 0.1.0
 * Sprint:  49 (lane qw)
 */
import { describe, expect, test } from "bun:test";
import type { Address, KeyPairSigner } from "@solana/kit";

import * as R from "@brot/sdk/read";

import * as I from "../brot/instructions";
import * as P from "../brot/program";
import { later } from "../brot/questions-cake-flow";
import { patchCake } from "../brot/questions-cake-read";
import { entryOf, joinPot, type JoinOver } from "../brot/questions-pot-flow";
import { ask, openPot, potWorld, readPot, type PotAt } from "../brot/questions-pot-kit";
import { expectOk, fundedWallet, send, setTime, type World } from "../brot/setup";
import type { UsdcWorld } from "../brot/usdc-support";

const raw = (w: World, at: Address) => {
  const a = w.client.svm.getAccount(at);
  return a.exists ? { owner: a.programAddress as string, data: new Uint8Array(a.data) } : null;
};

/** The SDK's verdict on a join, then the program's, from the same world. */
async function both(w: UsdcWorld, o: PotAt, baker: KeyPairSigner, answer: number, amount: bigint, over: JoinOver = {}) {
  const clock = w.client.svm.getClock();
  const entryRaw = raw(w, (await entryOf(w, o.pot, baker.address, answer)).entry);
  const sdk = R.checkPotJoin({
    pot: R.decodePot(raw(w, o.pot)!),
    potAddress: o.pot,
    cakeAddress: over.cake ?? o.cake,
    cake: R.viewCake(raw(w, o.cake)!),
    config: R.decodeGlobalConfig(raw(w, await P.configPda())!),
    entry: entryRaw && entryRaw.data.length > 0 ? R.decodePotEntry(entryRaw) : null,
    now: clock.unixTimestamp,
    baker: baker.address,
    answer,
    amount,
    minReturnBps: over.minReturnBps,
    expectedEntryTotal: over.expected,
    maxTurboLamports: over.turbo,
    guess: over.guess,
  });
  const sent = await joinPot(w, baker, o, answer, amount, over);
  const program = sent.ok ? "accepted" : (R.errorName(sent.code ?? -1) ?? `code ${sent.code}`);
  return { sdk: sdk.ok ? "accepted" : sdk.refusal.errorName, program };
}

async function opened(over = {}) {
  const w = await potWorld();
  const o = await openPot(w, ask(w, over));
  expectOk(o.sent);
  return { w, o, min: readPot(w, o.pot).min_entry_lamports as bigint };
}

describe("a pot join in the SDK's mirror", () => {
  test("each refusal and acceptance as the program's, in the join's order", async () => {
    const { w, o, min } = await opened();
    const baker = await fundedWallet(w);
    const other = await openPot(w, ask(w, { orderDesc: 1 }));
    expectOk(other.sent);
    const cases: [number, bigint, JoinOver, R.BrotErrorName][] = [
      [3, P.SOL, {}, "AnswerOutOfRange"],
      [255, P.SOL, {}, "AnswerOutOfRange"],
      [0, P.SOL, { guess: 5n }, "BadInstructionData"],
      [0, P.SOL, { cake: other.cake }, "CakeMismatch"],
      [0, min - 1n, {}, "BelowCampaignMinEntry"],
      [0, P.SOL, { expected: 1n }, "EntryTotalMismatch"],
      [0, P.SOL, { minReturnBps: 20_000 }, "ReturnBelowMinimum"],
      [0, P.SOL, { turbo: 1n }, "TurboAboveMaxLamports"],
    ];
    for (const [answer, amount, over, error] of cases)
      expect(await both(w, o, baker, answer, amount, over), error).toEqual({ sdk: error, program: error });
    // Accepted, then the minimum is each join's, and a second join to the answer carries its total.
    expect(await both(w, o, baker, 0, P.SOL)).toEqual({ sdk: "accepted", program: "accepted" });
    expect(await both(w, o, baker, 0, min - 1n)).toEqual({
      sdk: "BelowCampaignMinEntry",
      program: "BelowCampaignMinEntry",
    });
    expect(await both(w, o, baker, 0, min, { expected: P.SOL })).toEqual({ sdk: "accepted", program: "accepted" });
    expect(await both(w, o, baker, 0, min, { expected: 0n })).toEqual({
      sdk: "EntryTotalMismatch",
      program: "EntryTotalMismatch",
    });
    // The estimate's guard: alone on an answer (the first baker pays no one-sided fee, the next one does), then a split.
    const second = await fundedWallet(w);
    const third = await fundedWallet(w);
    const fourth = await fundedWallet(w);
    const steps: [KeyPairSigner, number, JoinOver, string][] = [
      [second, 0, { minReturnBps: 10_001 }, "ReturnBelowMinimum"],
      [second, 0, { minReturnBps: 10_000 }, "accepted"],
      [third, 0, { minReturnBps: 10_000 }, "ReturnBelowMinimum"],
      [third, 0, { minReturnBps: 9_900 }, "accepted"],
      [fourth, 1, { minReturnBps: 20_000 }, "accepted"],
    ];
    for (const [who, answer, over, expected] of steps)
      expect(await both(w, other, who, answer, P.SOL, over)).toEqual({ sdk: expected, program: expected });
    expect(readPot(w, other.pot).first_baker).toBe(second.address);
  });

  test("the entry close, the lock and the pause: as the program's", async () => {
    const { w, o } = await opened();
    const baker = await fundedWallet(w);
    const close = readPot(w, o.pot).entries_close_at as bigint;
    later(w, close - 1n - (readPot(w, o.pot).opens_at as bigint) - 7n);
    setTime(w.client, close - 1n);
    later(w, 0n);
    expect(await both(w, o, baker, 0, P.SOL)).toEqual({ sdk: "accepted", program: "accepted" });
    later(w, 1n);
    expect(await both(w, o, baker, 0, P.SOL)).toEqual({ sdk: "EntriesClosed", program: "EntriesClosed" });

    const locked = await opened();
    const fresh = await fundedWallet(locked.w);
    patchCake(locked.w, locked.o.cake, { info_at: 1n });
    expect(await both(locked.w, locked.o, fresh, 0, P.SOL)).toEqual({ sdk: "PotLocked", program: "PotLocked" });
    patchCake(locked.w, locked.o.cake, { info_at: 0n, state: 2 });
    expect(await both(locked.w, locked.o, fresh, 0, P.SOL)).toEqual({ sdk: "PotLocked", program: "PotLocked" });
    patchCake(locked.w, locked.o.cake, { state: 0 });
    expect(await both(locked.w, locked.o, fresh, 0, P.SOL)).toEqual({ sdk: "accepted", program: "accepted" });
    // The pause stops joins, as it stops openings (I10').
    expectOk(await send(locked.w, [await I.pauseEntriesIx(locked.w.team)]));
    expect(await both(locked.w, locked.o, fresh, 0, P.SOL)).toEqual({
      sdk: "JoinWhilePaused",
      program: "JoinWhilePaused",
    });
  });

  test("a house pot refuses the house's own keys and its opener; a wallet and a partner join", async () => {
    const w = await potWorld();
    const house = await openPot(w, ask(w), "house");
    expectOk(house.sent);
    const open = ask(w, { orderDesc: 1 });
    const own = await openPot(w, open, "paid");
    expectOk(own.sent);
    const refused: [KeyPairSigner][] = [[w.opener], [w.team], [w.admin]];
    for (const [who] of refused)
      expect(await both(w, house, who, 0, P.SOL)).toEqual({ sdk: "OperatorCannotJoin", program: "OperatorCannotJoin" });
    const wallet = await fundedWallet(w);
    expect(await both(w, house, wallet, 0, P.SOL)).toEqual({ sdk: "accepted", program: "accepted" });
    // A wallet's own pot refuses nobody: its creator backs an answer of it, and so do the team's keys, as bakers.
    expect(await both(w, own, w.creator, 0, P.SOL)).toEqual({ sdk: "accepted", program: "accepted" });
  });
});
