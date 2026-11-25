/**
 * Purpose: the pot's sentences as the fix round words them (QUESTION-FORMATS-SPEC 1.0.5 sections 7.1, 7.5 and 7.8; red team
 *          M2, L3 and L4, coordinator M1 to M3, L1 and L2): an opening says what its price becomes (the pot's prize and the
 *          opening fee, with the terms the screen read) and the token vault's rent in USDC; a credit stays spent; a house
 *          opening pays only the rents; a cancel names what the creator loses, from the pot the screen read or both
 *          readings; a prize says when it comes back and its refusals; the contest's stages take their lengths from the pot
 *          and say "the length the pot copied at opening" without it; a re-read says what a short page does; a team void
 *          of `StaleFeed` is a house failure that returns the opening fee; a subject's direction and field are said when
 *          nonzero; a re-read's page is twenty proofs at most, as the program walks them. Needs no binary.
 *          Filter: `bun test tests/ -t "the pot's sentences"`.
 * Version: 0.1.0
 * Sprint:  49 (lane qw, the fix round)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner, type Instruction } from "@solana/kit";

import * as R from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import { sampleBytes } from "../brot/idl";

const KEY = Uint8Array.from({ length: 32 }, (_, i) => 7 * i + 3);
const NOTE = new Uint8Array(32).fill(9);
const SOL = 1_000_000_000n;
const devnet = { cluster: "devnet" as const };
const fresh = async () => (await generateKeyPairSigner()).address;
const one = (ix: Instruction, context: T.SummaryContext = devnet) =>
  T.summarizeInstructions([ix], { context }).items[0]!;
const ASK: T.PotAsk = {
  format: R.Format.MultipleChoice,
  answerCount: 3,
  subjects: [0, 1, 2].map((feedIndex) => ({ source: R.SubjectSource.PythPrice, feedIndex })),
  deadlineAt: 1_800_000_300n,
};
const TERMS = {
  version: 6,
  tier: R.Tier.Loaf,
  feeBps: 1000,
  oneSidedFeeBps: 100,
  creatorShareBps: 100,
  openingPrizeBps: 8500,
  minEntryLamports: 1n,
};

function pot(over: Partial<R.Pot>): R.Pot {
  const bytes = sampleBytes("Pot");
  bytes.set([R.ACCOUNT_TAG.pot, R.LAYOUT_VERSION.pot], 0);
  return { ...R.decodePot({ owner: R.PROGRAM_ID, data: bytes }), ...over };
}

describe("the pot's sentences", () => {
  test("an opening says what its price becomes, the token vault's rent, a credit that stays spent, a free house pot", async () => {
    const who = await generateKeyPairSigner();
    const mint = await fresh();
    const open = { creator: who, ask: ASK, questionKey: KEY, expectedParamsVersion: 6, tier: R.Tier.Loaf };
    const paid = await T.buildPotOpen({ ...open, maxLamports: SOL });
    expect(one(paid).text).toContain("the payment splits into the pot's prize and the opening fee");
    const read = one(paid, { ...devnet, terms: TERMS }).text;
    expect(read).toContain(
      `${R.formatBps(8500)} of the payment becomes the pot's prize and the rest is the opening fee`,
    );
    expect(read).toContain("Brot's unless a technical failure voids the question");
    expect(read).toContain(`the creator's share is ${R.formatBps(100)} of the entries`);
    // Another tier's terms are not shown as this tier's.
    expect(one(paid, { ...devnet, terms: { ...TERMS, tier: R.Tier.Bakery } }).text).toContain("at the tier's rate");
    const sol = one(paid).text;
    const usdc = one(await T.buildPotOpen({ ...open, maxLamports: 500_000_000n, usdc: { mint } })).text;
    expect([sol, usdc]).toEqual([
      expect.stringContaining("its vault, its Cake"),
      expect.stringContaining("its vault and its token vault"),
    ]);
    const sum = (text: string) => Number(/about (\d+\.\d+) SOL/.exec(text)![1]);
    expect(sum(usdc) - sum(sol)).toBeCloseTo(0.00203928, 7);
    const credit = one(await T.buildPotOpen({ ...open, credit: true, maxLamports: 0n })).text;
    expect(credit).toContain("which stays spent whatever becomes of the pot; nothing to pay but");
    const house = one(
      await T.buildHousePotOpen({ opener: who, ask: ASK, questionKey: KEY, expectedParamsVersion: 6 }),
    ).text;
    expect(house).toContain("who pays only the rents of the pot");
  });

  test("a cancel names what the creator loses: both readings unread, the one that applies read", async () => {
    const who = await generateKeyPairSigner();
    const at = await R.potAddress(KEY);
    const ix = await T.buildPotCreatorCancel({ canceller: who, pot: at });
    const unread = one(ix).text;
    expect(unread).toContain("(the prize back to the creator; Brot keeps the opening fee)");
    expect(unread).toContain("a credit that opened it stays spent");
    expect(unread).not.toContain("opened again");
    const ctx = (flags: number) => ({ ...devnet, pots: new Map([[at as string, pot({ flags })]]) });
    const paid = one(ix, ctx(0)).text;
    expect(paid).toContain("as its creator");
    expect(paid).not.toContain("stays spent");
    expect(one(ix, ctx(R.POT_FLAGS.credit)).text).toContain("a credit that opened it stays spent");
    const house = one(ix, ctx(R.POT_FLAGS.house)).text;
    expect(house).toContain("for the house");
    expect(house).toContain("a house pot holds no prize of its own and no opening fee");
  });

  test("a prize says when it comes back, and what the program refuses", async () => {
    const who = await generateKeyPairSigner();
    const pot0 = await R.potAddress(KEY);
    const text = one(
      await T.buildPotAddPrize({ sponsor: who, pot: pot0, usd: 500n, maxLamports: 3n * SOL, expectedParamsVersion: 6 }),
    ).text;
    for (const words of [
      "which joins the winners' prize in a split and comes back to the sponsor otherwise",
      "held until the pot closes, which comes back with the pot part on a void",
      "while the SPONSOR switch is off, outside the sponsorship range or past the pot's three sponsor places",
      "above US$1,000,000 (its creator, whose prize takes no place)",
      "or for a second prize from this wallet",
    ])
      expect(text).toContain(words);
  });

  test("the contest's stages are the pot's own lengths; a re-read says what a short page does", async () => {
    const who = await generateKeyPairSigner();
    const at = await R.potAddress(KEY);
    const team = { teamMember: who, pot: at };
    const lengths = (one: number, two: number) => ({
      ...devnet,
      pots: new Map([[at as string, pot({ contestStage1Secs: one, contestStage2Secs: two })]]),
    });
    const stage1 = await T.buildTeamPotOpenContest({ ...team, stage: R.ContestStage.Stage1 });
    const read = one(stage1, lengths(86_400, 172_800)).text;
    expect(read).toContain("(stage 1, 24 hours)");
    expect(read).toContain("gives the admin stage 2 (48 hours)");
    expect(one(stage1, lengths(90, 7_200)).text).toContain("(stage 1, 90 seconds)");
    expect(one(stage1, lengths(90, 7_200)).text).toContain("stage 2 (2 hours)");
    expect(one(stage1).text).toContain("the length the pot copied at opening");
    const empty = one(await T.buildPotReread({ pot: at })).text;
    expect(empty).toContain("no proof offered, which sends the question to the admin while a price record remains");
    expect(empty).toContain("a short page while records remain sends the question to the admin");
    expect(empty).toContain("(PotAlreadyFinal)");
    // A page is one proof per record after the cursor: a baseline and a measure for each of ten subjects, twenty at most.
    const proofs = await Promise.all(Array.from({ length: 21 }, fresh));
    expect(one(await T.buildPotReread({ pot: at, proofs: proofs.slice(0, 20) })).trusted).toBe(true);
    expect(one(await T.buildPotReread({ pot: at, proofs })).trusted).toBe(false);
    const stale = await T.buildTeamPotVoid({ ...team, reason: R.VoidReason.StaleFeed, noteHash: NOTE });
    expect(one(stale).text).toContain("a house failure, which returns the opening fee");
    const outside = await T.buildTeamPotVoid({ ...team, reason: R.VoidReason.TeamOutsideCause, noteHash: NOTE });
    expect(one(outside).text).toContain("an outside cause, which leaves the opening fee with Brot");
  });

  test("a subject's direction and field are said when nonzero, and a spare slot that is not zero", async () => {
    const who = await generateKeyPairSigner();
    const base = { creator: who, questionKey: KEY, expectedParamsVersion: 6, tier: R.Tier.Loaf, maxLamports: SOL };
    const odd = {
      ...ASK,
      subjects: ASK.subjects.map((s, i) => (i === 1 ? { ...s, direction: R.Direction.Below, field: 2 } : s)),
    };
    const text = one(await T.buildPotOpen({ ...base, ask: odd })).text;
    expect(text).toContain("(group 0, field 2, direction Below)");
    expect(text.match(/\(group 0\)/g)).toHaveLength(2);
    const ix = await T.buildPotOpen({ ...base, ask: ASK });
    expect(one(ix).text).not.toContain("slot past the count");
    // Slot 4 of the ten subject arguments, past `subject_count`: its `source` byte, set to 1.
    const data = Uint8Array.from(ix.data as Uint8Array);
    const at = 1 + 3 + 153 + 5 * 3 + 0;
    data[at] = 1;
    expect(one({ ...ix, data }).text).toContain("a subject slot past the count is not zero, which the program refuses");
  });
});
