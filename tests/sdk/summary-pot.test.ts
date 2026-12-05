/**
 * Purpose: the signed-bytes summary of a pot's instructions (QUESTION-FORMATS-SPEC 1.0.5 sections 5.1, 7.8 and 8.2;
 *          Sprint 49's 55 to 59, 63 to 67 and 77): each instruction the SDK builds is trusted on devnet, said from its
 *          own bytes, with the most it takes from the signer (lamports, or USDC units and no lamports); it is never
 *          trusted on mainnet nor with no cluster named; exactly the accounts each takes after its listed ones (an
 *          opening's and a join's none but a USDC tail, a re-read's proofs, a USDC move's tail with the pot's own token
 *          vault and the payer's own USDC account, three accounts for a credit or a house opening), and anything else
 *          refused: a live price, a lock account, a writable extra, a tail on a pot the screen did not read or read as
 *          SOL, another vault, another wallet's token account; and the bytes the program refuses are said so. Needs no binary.
 *          Its join, prize and review sentences are in `./summary-pot-moves.test.ts`.
 *          Filter: `bun test tests/ -t "the summary of a pot"`.
 * Version: 0.2.0 (the fix round: no live price or lock account, a credit's tail of three; 0.1.0)
 * Sprint:  49 (lane qw)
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

const ASK: T.PotAsk = {
  format: R.Format.MultipleChoice,
  answerCount: 3,
  subjects: [0, 1, 2].map((feedIndex) => ({ source: R.SubjectSource.PythPrice, feedIndex, group: feedIndex })),
  deadlineAt: 1_800_000_300n,
  values: [5n, -9n],
};

describe("the summary of a pot", () => {
  test("an opening: trusted on devnet only, its question and its payment from the bytes", async () => {
    const who = await generateKeyPairSigner();
    const pot = await R.potAddress(KEY);
    const open = { creator: who, ask: ASK, questionKey: KEY, expectedParamsVersion: 6 };
    const paid = await T.buildPotOpen({ ...open, tier: R.Tier.Batch, maxLamports: 9n * SOL });
    const item = one(paid);
    expect([item.trusted, item.name, item.lamportsAtMost, item.units]).toEqual([true, "PotOpen", 9n * SOL, 0n]);
    expect(item.text).toContain(`Open pot ${pot} on a MultipleChoice question with 3 answers over 3 subjects`);
    expect(item.text).toContain("values [5, -9, 0, 0, 0, 0, 0, 0]");
    expect(item.text).toContain(`created by ${who.address}, who pays the Batch tier's price into its vault`);
    expect(item.text).toContain("at most 9.000000000 SOL");
    expect(item.text).toContain("under creation rules version 6");
    // The devnet build's only: mainnet, and a summary not told its cluster, never trust it.
    for (const context of [{ cluster: "mainnet" as const }, {}]) {
      const off = one(paid, context);
      expect([off.trusted, off.text]).toEqual([false, expect.stringContaining("exists only in the devnet build")]);
    }
    const credit = one(await T.buildPotOpen({ ...open, tier: R.Tier.Loaf, credit: true, maxLamports: 0n }));
    expect([credit.trusted, credit.lamportsAtMost]).toEqual([true, 0n]);
    expect(credit.text).toContain("with one Loaf Levain credit");
    expect(credit.text).toContain("nothing to pay");
    const [op, mint] = [await fresh(), await fresh()];
    const house = one(
      await T.buildHousePotOpen({ opener: who, ask: ASK, questionKey: KEY, expectedParamsVersion: 6, operators: [op] }),
    );
    expect([house.trusted, house.lamportsAtMost]).toEqual([true, 0n]);
    expect(house.text).toContain(`a house demonstration whose operator 1 ${op} may not join`);
    // USDC is in the opening's own bytes: units, and no lamports but rents.
    const usdc = one(await T.buildPotOpen({ ...open, tier: R.Tier.Loaf, maxLamports: 500_000_000n, usdc: { mint } }));
    expect([usdc.trusted, usdc.lamportsAtMost, usdc.units]).toEqual([true, 0n, 500_000_000n]);
    expect(usdc.text).toContain("at most 500 USDC");
  });

  test("an opening's accounts after its own: nothing in SOL; a USDC tail of four paid, three for a credit or the house", async () => {
    const who = await generateKeyPairSigner();
    const [extra, other, mint] = [await fresh(), await fresh(), await fresh()];
    const open = {
      creator: who,
      ask: ASK,
      questionKey: KEY,
      tier: R.Tier.Loaf,
      maxLamports: SOL,
      expectedParamsVersion: 1,
    };
    const good = await T.buildPotOpen(open);
    expect(one(good).trusted).toBe(true);
    const more = (ix: Instruction, address: Address, role = AccountRole.READONLY): Instruction => ({
      ...ix,
      accounts: [...(ix.accounts ?? []), { address, role }],
    });
    // This build's one pair reads nothing at an opening: any account after the listed ones is refused, as the program does.
    for (const role of [AccountRole.READONLY, AccountRole.WRITABLE])
      expect(one(more(good, extra, role)).trusted).toBe(false);
    // A USDC opening's tail: the pot's own token vault third, the creator's own USDC account fourth.
    const usdc = await T.buildPotOpen({ ...open, usdc: { mint } });
    expect(one(usdc).trusted).toBe(true);
    const swap = (ix: Instruction, at: number): Instruction => ({
      ...ix,
      accounts: (ix.accounts ?? []).map((m, i, all) => (i === all.length - at ? { ...m, address: other } : m)),
    });
    expect(one(swap(usdc, 2)).text).toContain("is not the pot's token vault");
    expect(one(swap(usdc, 1)).text).toContain(`is not ${who.address}'s own USDC account`);
    // A token tail on a SOL opening is an account the instruction does not take.
    expect(one({ ...good, accounts: [...(good.accounts ?? []), ...(usdc.accounts ?? []).slice(-4)] }).trusted).toBe(
      false,
    );
    // A credit opening in USDC takes three: the payer's account is the paid opening's alone (red team M1).
    const credit = await T.buildPotOpen({ ...open, credit: true, maxLamports: 0n, usdc: { mint } });
    expect([one(credit).trusted, one(credit).units]).toEqual([true, 0n]);
    const withPayer = more(credit, await T.ataAddress(who.address, mint), AccountRole.WRITABLE);
    expect(one(withPayer).trusted).toBe(false);
    // A paid opening without the payer's account is not what the program takes either.
    const paidShort: Instruction = { ...usdc, accounts: (usdc.accounts ?? []).slice(0, -1) };
    expect(one(paidShort).trusted).toBe(false);
    const house = await T.buildHousePotOpen({
      opener: who,
      ask: ASK,
      questionKey: KEY,
      expectedParamsVersion: 1,
      usdc: { mint },
    });
    expect(one(house).trusted).toBe(true);
    expect(one(more(house, await T.ataAddress(who.address, mint), AccountRole.WRITABLE)).trusted).toBe(false);
  });
});
