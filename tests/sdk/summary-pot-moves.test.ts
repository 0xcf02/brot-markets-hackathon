/**
 * Purpose: the signed-bytes summary of a pot's moves after its opening (Sprint 49's 56 to 59, 63 to 67 and 77): a join
 *          and a voucher join (the answer, the amount, the Turbo bound, a guess, the guards; a USDC tail only on a pot the
 *          screen read as USDC, never a lock account), the prize, the cancel, the review and the contest (what each does,
 *          and the bytes the program refuses). Needs no binary. Filter: `bun test tests/ -t "the summary of a pot's moves"`.
 * Version: 0.1.0
 * Sprint:  49 (lane qw, the fix round: split from summary-pot.test.ts)
 */
import { describe, expect, test } from "bun:test";
import { AccountRole, generateKeyPairSigner, type Address, type Instruction } from "@solana/kit";

import * as R from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import { sampleBytes } from "../brot/idl";

const KEY = Uint8Array.from({ length: 32 }, (_, i) => 7 * i + 3);
const NOTE = new Uint8Array(32).fill(9);
const SOL = 1_000_000_000n;
const devnet = { cluster: "devnet" as const };
const fresh = async () => (await generateKeyPairSigner()).address;
const one = (ix: Instruction, context: T.SummaryContext = devnet) => {
  const summary = T.summarizeInstructions([ix], { context });
  return { ...summary.items[0]!, units: summary.unitsAtMost };
};

/** A decoded `Pot` in `currency`, as a screen would have read it. */
function potIn(currency: R.Currency): R.Pot {
  const bytes = sampleBytes("Pot");
  bytes.set([R.ACCOUNT_TAG.pot, R.LAYOUT_VERSION.pot], 0);
  return { ...R.decodePot({ owner: R.PROGRAM_ID, data: bytes }), currency };
}

describe("the summary of a pot's moves", () => {
  test("a join: its answer, amount, Turbo bound, guess and guards; a tail only on a pot the screen read as USDC", async () => {
    const who = await generateKeyPairSigner();
    const pot = await R.potAddress(KEY);
    const ask = { baker: who, pot, answer: 2, minReturnBps: 9_500, expectedEntryTotal: 0n, joinIndex: 0 };
    const join = one(await T.buildPotJoin({ ...ask, amount: 2n * SOL, maxTurboLamports: SOL / 10n }));
    expect([join.trusted, join.lamportsAtMost, join.units]).toEqual([true, 2n * SOL + SOL / 10n, 0n]);
    expect(join.text).toContain(
      `Join pot ${pot} on answer 2 (counted from 0) with 2.000000000 SOL from ${who.address}`,
    );
    expect(join.text).toContain("at most 0.100000000 SOL");
    expect(join.text).toContain("the rents of the entry and of the join's record");
    // A nonzero guess is trusted only on a pot the screen read as a typed guess's (no answers; Sprint 53, red team L5).
    const guessJoin = await T.buildPotJoin({ ...ask, answer: 0, amount: SOL, guess: 42n, expectedEntryTotal: SOL });
    expect(one(guessJoin).trusted).toBe(false);
    const guessPot = { ...potIn(R.Currency.Sol), answerCount: 0 };
    const guess = one(guessJoin, { ...devnet, pots: new Map([[pot, guessPot]]) });
    expect(guess.trusted).toBe(true);
    expect(guess.text).toContain("with the guess 42");
    // A negative guess is a value the program refuses (GuessOffGrid): the summary does not trust it.
    expect(
      one(await T.buildPotJoin({ ...ask, answer: 0, amount: SOL, guess: -42n, expectedEntryTotal: SOL })).trusted,
    ).toBe(false);
    expect(guess.text).toContain("the baker's total on that answer is not 1.000000000 SOL");
    expect(one(await T.buildPotJoin({ ...ask, answer: 8, amount: SOL })).text).toContain("AnswerOutOfRange");
    const [lock, mint, loader] = [await fresh(), await fresh(), await fresh()];
    // No lock account is trusted: this build's one pair reads nothing at a join, and the program refuses one.
    const plain = await T.buildPotJoin({ ...ask, amount: SOL });
    const locked = { ...plain, accounts: [...(plain.accounts ?? []), { address: lock, role: AccountRole.READONLY }] };
    expect(one(locked).trusted).toBe(false);
    const usdcIx = await T.buildPotJoin({ ...ask, amount: 30_000_000n, maxTurboLamports: 1_000_000n, usdc: { mint } });
    // Not read, or read as SOL: the tail is never trusted. Read as USDC: units, no lamports.
    expect(one(usdcIx).trusted).toBe(false);
    const read = (currency: R.Currency) => ({ ...devnet, pots: new Map([[pot as string, potIn(currency)]]) });
    expect(one(usdcIx, read(R.Currency.Sol)).trusted).toBe(false);
    const usdc = one(usdcIx, read(R.Currency.Usdc));
    expect([usdc.trusted, usdc.lamportsAtMost, usdc.units]).toEqual([true, 0n, 31_000_000n]);
    expect(usdc.text).toContain(`with 30 USDC from ${who.address}'s token account`);
    // A USDC pot's join without its tail is not what the instruction takes.
    expect(one(await T.buildPotJoin({ ...ask, amount: SOL }), read(R.Currency.Usdc)).trusted).toBe(false);
    const spent = one(await T.buildPotVoucherJoin({ ...ask, nonce: 4n, loader, maxTurboLamports: 7n }));
    expect([spent.trusted, spent.lamportsAtMost]).toEqual([true, 7n]);
    expect(spent.text).toContain(`its rent goes back to its loader ${loader}`);
  });

  test("the prize, the cancel, the review and the contest: what each does, and the bytes the program refuses", async () => {
    const who = await generateKeyPairSigner();
    const pot = await R.potAddress(KEY);
    const prize = one(
      await T.buildPotAddPrize({ sponsor: who, pot, usd: 500n, maxLamports: 3n * SOL, expectedParamsVersion: 6 }),
    );
    expect([prize.trusted, prize.lamportsAtMost]).toEqual([true, 3n * SOL]);
    expect(prize.text).toContain(`Add a prize to pot ${pot} from ${who.address}`);
    const cancel = one(await T.buildPotCreatorCancel({ canceller: who, pot }));
    expect([cancel.trusted, cancel.lamportsAtMost]).toEqual([true, 0n]);
    const team = { teamMember: who, pot };
    expect(one(await T.buildTeamPotConfirm(team)).text).toContain(`Confirm the result of pot ${pot}`);
    const voided = one(await T.buildTeamPotVoid({ ...team, reason: R.VoidReason.TeamHouseFailure, noteHash: NOTE }));
    expect([voided.trusted, voided.text]).toEqual([
      true,
      expect.stringContaining("the whole question (TeamHouseFailure)"),
    ]);
    expect(voided.text).toContain("a house failure");
    // A reason only the program records is refused before any word is trusted.
    const bad = one(await T.buildTeamPotVoid({ ...team, reason: R.VoidReason.CreatorCancelled, noteHash: NOTE }));
    expect([bad.trusted, bad.text]).toEqual([false, expect.stringContaining("BadInstructionData")]);
    const stage1 = one(await T.buildTeamPotOpenContest({ ...team, stage: R.ContestStage.Stage1 }));
    expect(stage1.text).toContain(`Contest the result of pot ${pot} (stage 1, the length the pot copied at opening)`);
    const stage2 = one(await T.buildTeamPotOpenContest({ ...team, stage: R.ContestStage.Stage2 }));
    expect(stage2.text).toContain("to the admin (stage 2, the length the pot copied at opening)");
    const [a, b] = [await fresh(), await fresh()];
    const reread = one(await T.buildPotReread({ pot, proofs: [a, b] }));
    expect([reread.trusted, reread.text]).toEqual([true, expect.stringContaining(`the proofs ${a}, ${b}`)]);
    const decide = { admin: who, pot, noteHash: NOTE };
    const confirm = one(
      await T.buildAdminPotDecide({ ...decide, decision: R.ContestDecision.Confirm, voidReason: R.VoidReason.None }),
    );
    expect(confirm.text).toContain(`confirm the stored result of contested pot ${pot}`);
    const kill = one(
      await T.buildAdminPotDecide({
        ...decide,
        decision: R.ContestDecision.Void,
        voidReason: R.VoidReason.TeamOutsideCause,
      }),
    );
    expect(kill.text).toContain("an outside cause");
    // None of them takes an account after its own.
    for (const ix of [await T.buildTeamPotConfirm(team), await T.buildPotCreatorCancel({ canceller: who, pot })]) {
      const extra = { address: a, role: AccountRole.READONLY };
      expect(one({ ...ix, accounts: [...(ix.accounts ?? []), extra] }).trusted).toBe(false);
    }
  });

  test("a USDC move's fourth tail account is the payer's own USDC account: a voucher join, a join and a prize (diff audit M1)", async () => {
    const who = await generateKeyPairSigner();
    const pot = await R.potAddress(KEY);
    const [mint, loader, other] = [await fresh(), await fresh(), await fresh()];
    const read = { ...devnet, pots: new Map([[pot as string, potIn(R.Currency.Usdc)]]) };
    const ask = { baker: who, pot, answer: 1, minReturnBps: 9_500, expectedEntryTotal: 0n, joinIndex: 0 };
    const moves: [string, Instruction, number][] = [
      ["join", await T.buildPotJoin({ ...ask, amount: 30_000_000n, usdc: { mint } }), 4],
      ["voucher join", await T.buildPotVoucherJoin({ ...ask, nonce: 4n, loader, usdc: { mint } }), 5],
      [
        "prize",
        await T.buildPotAddPrize({
          sponsor: who,
          pot,
          usd: 500n,
          maxLamports: 3n * SOL,
          expectedParamsVersion: 6,
          usdc: { mint },
        }),
        4,
      ],
    ];
    for (const [name, ix, tail] of moves) {
      expect([name, one(ix, read).trusted]).toEqual([name, true]);
      const at = (ix.accounts?.length ?? 0) - tail + 3;
      const swapped = { ...ix, accounts: (ix.accounts ?? []).map((m, i) => (i === at ? { ...m, address: other } : m)) };
      const item = one(swapped, read);
      expect([name, item.trusted, item.text]).toEqual([name, false, expect.stringContaining("own USDC account")]);
    }
  });
});
