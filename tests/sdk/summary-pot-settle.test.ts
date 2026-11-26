/**
 * Purpose: the signed-bytes summary of a pot's tally, snapshot, settlement and close (Sprint 50's 68 and 70 to 76) and
 *          of two audit items (Sprint 49's I1 and the voucher join's fifth account): who is paid from the bytes (a
 *          baker, the stored creator, a sponsor, the fee vault, the rent payer); the tally's join accounts; a USDC pot's
 *          token tail with its recipient's own account and the fee vault's derived, and the escrow slots of a held
 *          account; every swapped or extra account refused; a team void or the admin's decision over a stored house
 *          failure refused from the pot the screen read. Needs no binary.
 *          Filter: `bun test tests/ -t "the summary of a pot's settlement"`.
 * Version: 0.1.0
 * Sprint:  50 (lane qw)
 */
import { describe, expect, test } from "bun:test";
import { AccountRole, generateKeyPairSigner, type Address, type Instruction } from "@solana/kit";

import * as R from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import { sampleBytes } from "../brot/idl";

const KEY = Uint8Array.from({ length: 32 }, (_, i) => 5 * i + 1);
const NOTE = new Uint8Array(32).fill(3);
const fresh = async () => (await generateKeyPairSigner()).address;
const devnet = { cluster: "devnet" as const };
const one = (ix: Instruction, context: T.SummaryContext = devnet) =>
  T.summarizeInstructions([ix], { context }).items[0]!;

function potOf(currency: R.Currency, fields: Partial<R.Pot> = {}): R.Pot {
  const bytes = sampleBytes("Pot");
  bytes.set([R.ACCOUNT_TAG.pot, R.LAYOUT_VERSION.pot], 0);
  return { ...R.decodePot({ owner: R.PROGRAM_ID, data: bytes }), currency, ...fields };
}
const read = (pot: Address, p: R.Pot): T.SummaryContext => ({ ...devnet, pots: new Map([[pot as string, p]]) });
/** `ix` with its account at `index` replaced by `address`. */
const swapped = (ix: Instruction, index: number, address: Address): Instruction => ({
  ...ix,
  accounts: (ix.accounts ?? []).map((m, i) => (i === index ? { ...m, address } : m)),
});
const keep = (ix: Instruction, n: number) => ({ ...ix, accounts: (ix.accounts ?? []).slice(0, n) });

describe("the summary of a pot's settlement", () => {
  test("in SOL each of the eight is trusted, names who is paid from its bytes, and takes nothing after its slots", async () => {
    const [baker, creator, sponsor, payer, other] = await Promise.all([fresh(), fresh(), fresh(), fresh(), fresh()]);
    const pot = await R.potAddress(KEY);
    const fee = await R.feeVaultAddress();
    const question = await R.questionAddress(KEY);
    const tally = await T.buildPotTally({ pot, baker, answer: 2, from: 0, to: 3 });
    const said: [Instruction, string[]][] = [
      [tally, ["Tally 3 join records", baker]],
      [await T.buildPotFinalize({ pot }), ["Take the snapshot of pot", "nothing is paid yet"]],
      [await T.buildPotSettleEntry({ pot, baker, answer: 2 }), [`to its stored baker ${baker}`, `fee vault ${fee}`]],
      [await T.buildPotCollectFee({ pot }), [`Brot's fee vault ${fee}`, "nobody else is paid"]],
      [await T.buildPotSettleCreatorShare({ pot, creator }), [`stored creator ${creator} only`]],
      [await T.buildPotSettlePrize({ pot, recipient: creator }), [`back from its vault to ${creator}, who opened it`]],
      [await T.buildPotSettleSponsorPrize({ pot, sponsor }), [`back from its vault to ${sponsor}`]],
      [
        await T.buildPotClose({ pot, rentPayer: payer, question }),
        [`the rents, and a creator's share that was reserved, go to ${payer}`, `the dust to Brot's fee vault ${fee}`],
      ],
    ];
    for (const [ix, words] of said) {
      const item = one(ix);
      expect([item.name, item.trusted, item.lamportsAtMost]).toEqual([item.name, true, 0n]);
      for (const w of words) expect(item.text).toContain(w);
      // Nothing after the listed slots but a tally's joins: an extra account is refused.
      const more = { ...ix, accounts: [...(ix.accounts ?? []), { address: other, role: AccountRole.READONLY }] };
      expect([item.name, one(more).trusted]).toEqual([item.name, false]);
    }
    // A tally takes at least one join, plain writable, and no more than a transaction holds.
    expect(one(keep(tally, 6)).trusted).toBe(false);
    const ro = {
      ...tally,
      accounts: tally.accounts!.map((m, i) => (i === 6 ? { ...m, role: AccountRole.READONLY } : m)),
    };
    expect(one(ro).text).toContain("plain writable");
    expect(one(await T.buildPotTally({ pot, baker, answer: 2, from: 0, to: 41 })).trusted).toBe(false);
    expect(one(await T.buildPotTally({ pot, baker, answer: 2, from: 0, to: 40 })).trusted).toBe(true);
  });

  test("a USDC pot: the token tail with the recipient's own account, the fee vault's and the escrow slots, each derived", async () => {
    const [baker, creator, sponsor, payer, mint] = await Promise.all([fresh(), fresh(), fresh(), fresh(), fresh()]);
    const pot = await R.potAddress(KEY);
    const usdc = { mint };
    const ctx = read(pot, potOf(R.Currency.Usdc, { mint }));
    const sol = read(pot, potOf(R.Currency.Sol));
    const question = await R.questionAddress(KEY);
    const ixs: [string, Instruction, number][] = [
      ["PotSettleEntry", await T.buildPotSettleEntry({ pot, baker, answer: 2, usdc }), 5],
      ["PotCollectFee", await T.buildPotCollectFee({ pot, usdc }), 4],
      ["PotSettleCreatorShare", await T.buildPotSettleCreatorShare({ pot, creator, usdc }), 4],
      ["PotSettlePrize", await T.buildPotSettlePrize({ pot, recipient: creator, usdc }), 4],
      ["PotSettleSponsorPrize", await T.buildPotSettleSponsorPrize({ pot, sponsor, usdc }), 4],
      ["PotClose", await T.buildPotClose({ pot, rentPayer: payer, question, usdc }), 4],
    ];
    for (const [name, ix, tail] of ixs) {
      const slots = (ix.accounts ?? []).length - tail;
      const trusted = one(ix, ctx);
      expect([name, trusted.trusted, trusted.lamportsAtMost]).toEqual([name, true, 0n]);
      // Read as SOL, or not read at all, a tail is never trusted.
      expect([name, one(ix, sol).trusted]).toEqual([name, false]);
      expect([name, one(ix).trusted]).toEqual([name, false]);
      // The tail's third account is the pot's own token vault; a swapped one is refused.
      const third = one(swapped(ix, slots + 2, await fresh()), ctx);
      expect(third.text).toContain("third account is not the pot's token vault");
      // The recipient's own account (or the fee vault's) is the fourth.
      expect(one(swapped(ix, slots + 3, await fresh()), ctx).trusted).toBe(false);
      // Without its tail, a USDC pot's settlement is not what the instruction takes.
      expect(one(keep(ix, slots), ctx).trusted).toBe(false);
    }
    // The entry's fifth account is the fee vault's token account for the mint.
    const entry = ixs[0]![1];
    const fifth = one(swapped(entry, entry.accounts!.length - 1, await fresh()), ctx);
    expect(fifth.text).toContain("fifth account is not Brot's fee vault's");
  });

  test("a held account: the escrow slots built are trusted; a wrong escrow, fee vault or count is refused", async () => {
    const [baker, creator, mint] = await Promise.all([fresh(), fresh(), fresh()]);
    const pot = await R.potAddress(KEY);
    const ctx = read(pot, potOf(R.Currency.Usdc, { mint }));
    const entry = await T.buildPotSettleEntry({ pot, baker, answer: 1, usdc: { mint }, escrow: true });
    const item = one(entry, ctx);
    expect(item.trusted).toBe(true);
    const escrow = await R.escrowAddress(pot, baker, mint);
    expect(item.text).toContain(`is frozen or no longer its own, so the payout goes to its escrow ${escrow}`);
    const n = entry.accounts!.length;
    expect(one(swapped(entry, n - 1, await fresh()), ctx).text).toContain(`is not ${baker}'s escrow in this pot`);
    expect(one(swapped(entry, n - 2, await fresh()), ctx).text).toContain("is not Brot's fee vault");
    expect(one(keep(entry, n - 1), ctx).text).toContain("the System Program, the fee vault and the recipient's escrow");
    // The share holds its creator's escrow too; the fee and the close take none.
    const share = await T.buildPotSettleCreatorShare({ pot, creator, usdc: { mint }, escrow: true });
    expect(one(share, ctx).trusted).toBe(true);
    const fee = await T.buildPotCollectFee({ pot, usdc: { mint } });
    const withEscrow = { ...fee, accounts: [...fee.accounts!, ...share.accounts!.slice(-3)] };
    expect(one(withEscrow, ctx).trusted).toBe(false);
  });

  test("a voucher join's fifth tail account is the voucher's own token account, derived (Sprint 49's audit)", async () => {
    const [baker, mint, loader] = await Promise.all([generateKeyPairSigner(), fresh(), fresh()]);
    const pot = await R.potAddress(KEY);
    const ctx = read(pot, potOf(R.Currency.Usdc, { mint }));
    const ix = await T.buildPotVoucherJoin({
      baker,
      pot,
      answer: 1,
      minReturnBps: 0,
      expectedEntryTotal: 0n,
      joinIndex: 0,
      nonce: 5n,
      loader,
      usdc: { mint },
    });
    expect(one(ix, ctx).trusted).toBe(true);
    const wrong = one(swapped(ix, ix.accounts!.length - 1, await fresh()), ctx);
    expect(wrong.trusted).toBe(false);
    expect(wrong.text).toContain("fifth account is not the voucher's own token account");
  });

  test("a team void or the admin's decision over a stored house failure is refused from the pot the screen read (I1)", async () => {
    const who = await generateKeyPairSigner();
    const pot = await R.potAddress(KEY);
    const stored = (voidReason: R.VoidReason) =>
      read(pot, potOf(R.Currency.Sol, { voidReason, status: R.Status.Contested }));
    const team = { teamMember: who, pot, noteHash: NOTE };
    const outside = await T.buildTeamPotVoid({ ...team, reason: R.VoidReason.TeamOutsideCause });
    const house = await T.buildTeamPotVoid({ ...team, reason: R.VoidReason.TeamHouseFailure });
    const houseFailures = [
      R.VoidReason.StaleFeed,
      R.VoidReason.MissedWindow,
      R.VoidReason.TeamHouseFailure,
      R.VoidReason.ExponentChanged,
    ];
    for (const reason of houseFailures) {
      const refused = one(outside, stored(reason));
      expect([reason, refused.trusted]).toEqual([reason, false]);
      expect(refused.text).toContain("HouseFailureRelabel");
      expect(one(house, stored(reason)).trusted).toBe(true);
    }
    // A stored outside cause, no stored reason, or a pot not read: the program decides.
    expect(one(outside, stored(R.VoidReason.UnreadableAccount)).trusted).toBe(true);
    expect(one(outside, stored(R.VoidReason.None)).trusted).toBe(true);
    expect(one(outside).trusted).toBe(true);
    const decide = (decision: R.ContestDecision, voidReason: R.VoidReason) =>
      T.buildAdminPotDecide({ admin: who, pot, decision, voidReason, noteHash: NOTE });
    const adminVoid = await decide(R.ContestDecision.Void, R.VoidReason.TeamOutsideCause);
    expect(one(adminVoid, stored(R.VoidReason.StaleFeed)).text).toContain("HouseFailureRelabel");
    expect(one(adminVoid, stored(R.VoidReason.UnreadableAccount)).trusted).toBe(true);
    // A confirmation relabels nothing.
    const confirm = await decide(R.ContestDecision.Confirm, R.VoidReason.None);
    expect(one(confirm, stored(R.VoidReason.StaleFeed)).trusted).toBe(true);
  });
});
