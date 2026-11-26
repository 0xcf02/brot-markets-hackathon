/**
 * Purpose: the settlement summary after Sprint 50's fix round (diff audit M1, L1, L2, L9 and the red team's L-5 and L-8): a tally
 *          takes only a run of its own entry's join records (a stranger's account, a gap or another entry's join is refused); the
 *          mint of a USDC tail is the pot's; the sponsor's prize says, from the pot read, that a creator's cancel of a pot that
 *          was paid to open keeps Brot's part; a USDC payout says it may be held; the tally's rent is held by the entry and the
 *          snapshot's three modes are named. Needs no binary. Filter: `bun test tests/ -t "the summary of a settlement, after the fix round"`.
 * Version: 0.1.0
 * Sprint:  50 (lane qw, the fix round)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner, type Address, type Instruction } from "@solana/kit";

import * as R from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import { sampleBytes } from "../brot/idl";

const KEY = Uint8Array.from({ length: 32 }, (_, i) => 5 * i + 1);
const fresh = async () => (await generateKeyPairSigner()).address;
const devnet = { cluster: "devnet" as const };
const one = (ix: Instruction, context: T.SummaryContext = devnet) =>
  T.summarizeInstructions([ix], { context }).items[0]!;
function potOf(fields: Partial<R.Pot> = {}): R.Pot {
  const bytes = sampleBytes("Pot");
  bytes.set([R.ACCOUNT_TAG.pot, R.LAYOUT_VERSION.pot], 0);
  return { ...R.decodePot({ owner: R.PROGRAM_ID, data: bytes }), ...fields };
}
const read = (pot: Address, p: R.Pot): T.SummaryContext => ({ ...devnet, pots: new Map([[pot as string, p]]) });
const swapped = (ix: Instruction, index: number, address: Address): Instruction => ({
  ...ix,
  accounts: (ix.accounts ?? []).map((m, i) => (i === index ? { ...m, address } : m)),
});

describe("the summary of a settlement, after the fix round", () => {
  test("a tally takes a run of its own entry's join records, from any index, and nothing else", async () => {
    const [baker, stranger, other] = await Promise.all([fresh(), fresh(), fresh()]);
    const pot = await R.potAddress(KEY);
    const run = await T.buildPotTally({ pot, baker, answer: 2, from: 3, to: 6 });
    expect(one(run).trusted).toBe(true);
    const joins = run.accounts!.length - 3;
    // A stranger's account in the run, a gap, the wrong order and another entry's join are each refused.
    expect(one(swapped(run, joins, stranger)).text).toContain("first join account is not one of");
    const last = run.accounts!.length - 1;
    expect(one(swapped(run, last, stranger)).trusted).toBe(false);
    const gap = await T.buildPotTally({ pot, baker, answer: 2, from: 3, to: 5 });
    const skip = swapped(gap, gap.accounts!.length - 1, run.accounts![run.accounts!.length - 1]!.address);
    expect(one(skip).trusted).toBe(false);
    const another = await T.buildPotTally({ pot, baker: other, answer: 2, from: 3, to: 6 });
    const mixed = { ...run, accounts: [...run.accounts!.slice(0, -3), ...another.accounts!.slice(-3)] };
    expect(one(mixed).trusted).toBe(false);
    expect(one(run).text).toContain("its rent held by the entry until it is paid");
  });

  test("a USDC tail's mint is the pot's own", async () => {
    const [baker, mint, wrong] = await Promise.all([fresh(), fresh(), fresh()]);
    const pot = await R.potAddress(KEY);
    const ix = await T.buildPotSettleEntry({ pot, baker, answer: 2, usdc: { mint } });
    expect(one(ix, read(pot, potOf({ currency: R.Currency.Usdc, mint }))).trusted).toBe(true);
    const other = one(ix, read(pot, potOf({ currency: R.Currency.Usdc, mint: wrong })));
    expect([other.trusted, other.text]).toEqual([false, expect.stringContaining("mint is not the pot's")]);
  });

  test("a sponsor's prize says what a creator's cancel keeps; a held USDC payout and the three modes are said", async () => {
    const [sponsor, creator, baker, mint] = await Promise.all([fresh(), fresh(), fresh(), fresh()]);
    const pot = await R.potAddress(KEY);
    const ix = await T.buildPotSettleSponsorPrize({ pot, sponsor });
    const cancelled = read(
      pot,
      potOf({ currency: R.Currency.Sol, voidReason: R.VoidReason.CreatorCancelled, origin: R.Origin.Paid }),
    );
    expect(one(ix, cancelled).text).toContain(
      "its pot part only: the creator's cancel of a pot that was paid to open keeps Brot's part",
    );
    expect(
      one(
        ix,
        read(
          pot,
          potOf({ currency: R.Currency.Sol, voidReason: R.VoidReason.CreatorCancelled, origin: R.Origin.House }),
        ),
      ).text,
    ).toContain("with Brot's part of it back after a void");
    // Not read: it says the exception rather than promise Brot's part after "a void".
    expect(one(ix).text).toContain("but not after the creator's cancel of a pot that was paid to open");
    // A USDC payout may be held (nothing paid, the entry stays open); a SOL pot's never says so.
    const usdc = read(pot, potOf({ currency: R.Currency.Usdc, mint }));
    const sol = read(pot, potOf({ currency: R.Currency.Sol }));
    const pay = await T.buildPotSettleEntry({ pot, baker, answer: 2, usdc: { mint } });
    const held = "closed, frozen or was never opened, the payout is sent to its escrow of this pot";
    expect(one(pay, usdc).text).toContain(held);
    const solPay = await T.buildPotSettleEntry({ pot, baker, answer: 2 });
    expect(one(solPay, sol).text).not.toContain("its escrow of this pot");
    for (const ix of [
      await T.buildPotSettleCreatorShare({ pot, creator, usdc: { mint } }),
      await T.buildPotSettlePrize({ pot, recipient: creator, usdc: { mint } }),
      await T.buildPotSettleSponsorPrize({ pot, sponsor, usdc: { mint } }),
    ])
      expect(one(ix, usdc).text).toContain(held);
    const finalize = one(await T.buildPotFinalize({ pot })).text;
    for (const part of [
      "each entry's money back less the 1% fee",
      "the money back less Brot's fee and the creator's share, with the opening prize going back too",
    ])
      expect(finalize).toContain(part);
  });
});
