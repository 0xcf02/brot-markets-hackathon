/**
 * Purpose: the typed guess's opening and join in the SDK against the binary (QUESTION-FORMATS-SPEC 1.0.6 section 6.7; Sprint 52): `validatePotOpen`'s
 *          verdict on an F7 question (question 79's shape: one Pyth price, no answers, a grid of three values) and `checkPotJoin`'s on a join
 *          to it (answer 0, the guess on the grid, the wallet's one guess, the estimate floor), each fed to both from the same LiteSVM
 *          world: the SDK's refusal against the program's, error for error, in the program's order. Needs the SBF build.
 *          Filter: `bun test tests/ -t "the typed guess in the SDK"`.
 * Version: 0.1.2 (Sprint 53, the train: a grid past 64 bits is refused by both, one at the bound accepted by both; 0.1.1)
 * Sprint:  52 (lane qw)
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";

import * as R from "@brot/sdk/read";
import { Format, SubjectSource } from "@brot/sdk/read";

import * as P from "../brot/program";
import { installLive } from "../brot/questions-new-kit";
import { joinPot } from "../brot/questions-pot-flow";
import { ask, E8, openPot, PotFormat, potWorld, readPot, type PotAt } from "../brot/questions-pot-kit";
import { fundedWallet } from "../brot/setup";
import type { UsdcWorld } from "../brot/usdc-support";
import { base, both, raw } from "./pot-open-both";

const FORMATS = (1 << Format.MultipleChoice) | (1 << Format.Guess);
const SOL = 3;
const GRID = [10n * E8, 410n * E8, 1n * E8];

const guess = (w: Parameters<typeof base>[0], over: Partial<R.PotAsk> = {}): R.PotAsk => ({
  ...base(w),
  format: Format.Guess,
  answerCount: 0,
  subjects: [{ source: SubjectSource.PythPrice, feedIndex: SOL }],
  values: GRID,
  ...over,
});

/** The SDK's verdict on a join of `amount` with `at`, then the program's. */
async function join(
  w: UsdcWorld,
  at: PotAt,
  baker: Awaited<ReturnType<typeof fundedWallet>>,
  o: { answer?: number; guess?: bigint; amount?: bigint; minReturnBps?: number } = {},
) {
  const clock = w.client.svm.getClock();
  const answer = o.answer ?? 0;
  const amount = o.amount ?? P.SOL;
  const entryAt = await P.potEntryPda(at.pot, baker.address, answer);
  const entryRaw = raw(w, entryAt);
  const sdk = R.checkPotJoin({
    pot: R.decodePot(raw(w, at.pot)!),
    potAddress: at.pot,
    cakeAddress: at.cake,
    cake: R.viewCake(raw(w, at.cake)!),
    config: R.decodeGlobalConfig(raw(w, await P.configPda())!),
    entry: entryRaw && entryRaw.owner === R.PROGRAM_ID ? R.decodePotEntry(entryRaw) : null,
    now: clock.unixTimestamp,
    epoch: clock.epoch,
    slot: clock.slot,
    baker: baker.address,
    answer,
    amount,
    guess: o.guess,
    minReturnBps: o.minReturnBps,
  });
  const sent = await joinPot(w, baker, at, answer, amount, { guess: o.guess, minReturnBps: o.minReturnBps });
  const program = sent.ok ? "accepted" : (R.errorName(sent.code ?? -1) ?? `code ${sent.code}`);
  return { sdk: sdk.ok ? "accepted" : sdk.refusal.errorName, program, estimate: sdk.ok ? sdk.estimateBps : null };
}

async function opened() {
  const w = await potWorld({ formats: FORMATS });
  const live = await installLive(w, ["SOL"]);
  const a = ask(w, { format: PotFormat.Guess, feeds: ["SOL"], answerCount: 0, values: GRID });
  const at = await openPot(w, a, "paid", { extra: live });
  if (!at.sent.ok) throw new Error(`the guess did not open: ${at.sent.error}`);
  return { w, at };
}

describe("the typed guess in the SDK", () => {
  test("its opening: the shape, the grid, the feed's live account; each refusal as the program's, in its order", async () => {
    const w = await potWorld({ formats: FORMATS });
    await installLive(w, ["SOL"]);
    const w2 = await potWorld({ formats: FORMATS });
    await installLive(w2, ["SOL"]);
    const outcome = async (over: Partial<R.PotAsk>) => both(w2, guess(w2, over));
    const bad: [string, Partial<R.PotAsk>][] = [
      ["an answer", { answerCount: 1 }],
      ["two answers", { answerCount: 3 }],
      ["no grid", { values: [] }],
      ["a step that does not divide the width", { values: [10n * E8, 410n * E8, 3n * E8] }],
      ["min at max", { values: [10n * E8, 10n * E8, E8] }],
      ["min above max", { values: [410n * E8, 10n * E8, E8] }],
      ["a zero step", { values: [10n * E8, 410n * E8, 0n] }],
      ["a negative minimum", { values: [-E8, 410n * E8, E8] }],
      ["a grid past 2^20 points", { values: [0n, 1_048_576n * E8, E8] }],
      ["a grid whose largest point is 2^63", { values: [0n, 2n ** 63n, 2n ** 63n] }],
      ["a grid of 101 points at 2^70 (Sprint 53 red team M1)", { values: [2n ** 70n, 2n ** 70n + 100n * E8, E8] }],
      ["a value past the grid", { values: [...GRID, 5n] }],
      ["an epoch", { epochStart: 5n, epochEnd: 6n }],
      ["an order", { orderDesc: true }],
      ["two subjects", { subjects: [guess(w2).subjects[0]!, { source: SubjectSource.PythPrice, feedIndex: 0 }] }],
      ["a Clock subject", { subjects: [{ source: SubjectSource.Clock }] }],
      ["a direction", { subjects: [{ source: SubjectSource.PythPrice, feedIndex: SOL, direction: 1 }] }],
    ];
    for (const [name, over] of bad) {
      const got = await outcome(over);
      expect([name, got.sdk]).toEqual([name, got.program]);
      expect([name, got.sdk === "accepted"]).toEqual([name, false]);
    }
    expect(await both(w, guess(w))).toEqual({ sdk: "accepted", program: "accepted" });
    expect(await both(w, guess(w))).toEqual({ sdk: "DuplicateQuestion", program: "DuplicateQuestion" });
    // The bound from below (second delta red team, L2): a grid whose largest point is 2^63 - 1 is ACCEPTED by both, so a smaller
    // constant in the SDK fails here; 2^63 is refused above.
    const w4 = await potWorld({ formats: FORMATS });
    await installLive(w4, ["SOL"]);
    const top = 2n ** 63n - 1n;
    expect(await both(w4, guess(w4, { values: [0n, top, top] }))).toEqual({ sdk: "accepted", program: "accepted" });
    // The feed's own live account, and no other.
    const sponsored = await R.sponsoredPriceAddress(R.feedsOf("devnet")[0]![0]);
    const w3 = await potWorld({ formats: FORMATS });
    await installLive(w3, ["SOL", "BTC"]);
    expect(await both(w3, guess(w3), "paid", { liveAt: sponsored as Address })).toEqual({
      sdk: "MetricAccountMismatch",
      program: "MetricAccountMismatch",
    });
  });

  test("its join: answer 0, the guess on the grid, the wallet's one guess, the estimate; as the program's", async () => {
    const { w, at } = await opened();
    const baker = await fundedWallet(w, 100n);
    const other = await fundedWallet(w, 100n);
    const q = R.viewCake(raw(w, at.cake)!);
    expect([q.content.guessMin, q.content.guessMax, q.content.guessStep]).toEqual(GRID);
    expect(readPot(w, at.pot).answer_count).toBe(0);
    const first = await join(w, at, baker, { guess: 120n * E8 });
    expect([first.sdk, first.program]).toEqual(["accepted", "accepted"]);
    for (const [name, o, error] of [
      ["answer 1", { answer: 1, guess: 120n * E8 }, "AnswerOutOfRange"],
      ["off the step", { guess: 120n * E8 + 1n }, "GuessOffGrid"],
      ["below the range", { guess: 9n * E8 }, "GuessOffGrid"],
      ["above the range", { guess: 411n * E8 }, "GuessOffGrid"],
      ["another guess by the same wallet", { guess: 121n * E8 }, "GuessAlreadySet"],
      ["a bound the floor cannot meet", { guess: 120n * E8, minReturnBps: 10_001 }, "ReturnBelowMinimum"],
    ] as const) {
      const got = await join(w, at, baker, o);
      expect([name, got.sdk, got.program]).toEqual([name, error, error]);
    }
    // The same guess adds money to it; another wallet is its own entry with its own guess.
    const more = await join(w, at, baker, { guess: 120n * E8 });
    expect([more.sdk, more.program]).toEqual(["accepted", "accepted"]);
    const second = await join(w, at, other, { guess: 121n * E8 });
    expect([second.sdk, second.program]).toEqual(["accepted", "accepted"]);
    // The estimate is the floor: the lesser of the money back less the one-sided fee and the join's own weight, in bps of it.
    expect(first.estimate).toBe(10_000n);
    expect(second.estimate! <= 10_000n && second.estimate! > 0n).toBe(true);
  });
});
