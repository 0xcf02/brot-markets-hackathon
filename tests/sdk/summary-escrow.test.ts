/**
 * Purpose: the signed-bytes summary of the escrow (Sprint 29b, V5-PROGRAM-SPEC 1.0.6 section 5.13): a USDC payout with
 *          its escrow slots is trusted only in their shape (the System Program read-only, then the fee vault and one
 *          escrow per recipient that needs one, plain writable; two for a creator share with a co-creator) and names
 *          each escrow; slots on a SOL campaign, a payout that takes none, or a wrong shape are never trusted; and
 *          `escrow_release` is said with its escrow, its recipient's token account and where its rent goes, moving no
 *          SOL from the signer. Filter: `bun test tests/ -t "the escrow's summary"`.
 * Version: 0.0.1
 * Sprint:  29b (USDC: the escrow, the co-creator's full split and a changeable mint)
 */
import { describe, expect, test } from "bun:test";
import { AccountRole, generateKeyPairSigner, type Instruction } from "@solana/kit";

import { Currency, decodeCampaign, escrowAddress, feeVaultAddress, USDC_MAINNET_MINT } from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import { openedCampaign } from "../brot/flows";
import { openingWorld } from "../brot/opening";
import * as P from "../brot/program";
import { accountData } from "../brot/setup";

const usdc = { mint: USDC_MAINNET_MINT };

/** A SOL campaign the screen reads as USDC (or SOL), with a co-creator when asked. */
async function context(currency: number, coCreator?: string) {
  const w = await openingWorld();
  const { campaign } = await openedCampaign(w, w.creator);
  const read = decodeCampaign({ owner: P.PROGRAM_ID, data: accountData(w, campaign) });
  const stored = { ...read, currency, ...(coCreator ? { coCreator } : {}) };
  return { w, campaign, context: { campaigns: new Map([[campaign as string, stored as typeof read]]) } };
}

const reshaped = (ix: Instruction, at: number, role: AccountRole): Instruction => ({
  ...ix,
  accounts: ix.accounts!.map((a, i) => (i === at ? { ...a, role } : a)),
});

describe("the escrow's summary", () => {
  test("a USDC payout with its escrow slots is trusted in their shape and names each escrow", async () => {
    const co = (await generateKeyPairSigner()).address;
    const { w, campaign, context: ctx } = await context(Currency.Usdc, co);
    const baker = (await generateKeyPairSigner()).address;
    const entry = await T.buildSettleEntry({ campaign, baker, usdc, escrow: true });
    const share = await T.buildSettleCreatorShare({
      ...{ campaign, creator: w.creator.address, coCreator: co, usdc },
      escrow: { creator: true, coCreator: true },
    });
    const read = T.summarizeInstructions([entry, share], { context: ctx });
    expect(read.trusted).toBe(true);
    expect(read.lamportsAtMost).toBe(0n);
    const [paid, shared] = read.items;
    expect(paid.text).toContain(
      `paid into its escrow ${await escrowAddress(campaign, baker, USDC_MAINNET_MINT)} instead`,
    );
    const both = `${await escrowAddress(campaign, w.creator.address, USDC_MAINNET_MINT)} and ${await escrowAddress(campaign, co, USDC_MAINNET_MINT)}`;
    expect(shared.text).toContain(both);
    // Without slots, no escrow is named.
    const plain = await T.buildSettleEntry({ campaign, baker, usdc });
    expect(T.summarizeInstructions([plain], { context: ctx }).items[0].text).not.toContain("escrow");
  });

  test("escrow slots of a wrong shape, on a SOL campaign or on a move that takes none are never trusted", async () => {
    const { campaign, context: usdcCtx } = await context(Currency.Usdc);
    const { context: solCtx } = await context(Currency.Sol);
    const baker = (await generateKeyPairSigner()).address;
    const entry = await T.buildSettleEntry({ campaign, baker, usdc, escrow: true });
    const n = entry.accounts!.length;
    const untrusted = (ix: Instruction, ctx = usdcCtx) => T.summarizeInstructions([ix], { context: ctx }).trusted;
    expect(untrusted(reshaped(entry, n - 3, AccountRole.WRITABLE))).toBe(false);
    expect(untrusted(reshaped(entry, n - 1, AccountRole.READONLY))).toBe(false);
    expect(untrusted({ ...entry, accounts: entry.accounts!.slice(0, -1) })).toBe(false);
    const extra = { address: await feeVaultAddress(), role: AccountRole.WRITABLE };
    expect(untrusted({ ...entry, accounts: [...entry.accounts!, extra] })).toBe(false);
    expect(untrusted(entry, solCtx)).toBe(false);
    const collect = await T.buildCollectFee({ campaign, usdc });
    const slots = await T.escrowSlots(campaign, USDC_MAINNET_MINT, [baker]);
    expect(untrusted({ ...collect, accounts: [...collect.accounts!, ...slots] })).toBe(false);
  });

  test("escrow_release names its escrow, its source, the recipient's token account and the rent's return", async () => {
    const [source, recipient] = [(await generateKeyPairSigner()).address, (await generateKeyPairSigner()).address];
    const ix = await T.buildEscrowRelease({ source, recipient, mint: USDC_MAINNET_MINT });
    const item = T.summarizeInstructions([ix]).items[0];
    expect(item).toMatchObject({ name: "EscrowRelease", trusted: true, lamportsAtMost: 0n });
    const escrow = await escrowAddress(source, recipient, USDC_MAINNET_MINT);
    expect(item.text).toContain(`Pay escrow ${escrow} (of ${source}, in mint ${USDC_MAINNET_MINT}) to ${recipient}'s`);
    expect(item.text).toContain(`rent back to Brot's fee vault ${await feeVaultAddress()}`);
    // The recipient signing, as the fee payer, for a token account of its own: trusted, the account named.
    const signer = await generateKeyPairSigner();
    const to = (await generateKeyPairSigner()).address;
    const own = await T.buildEscrowRelease({ source, recipient: signer.address, mint: USDC_MAINNET_MINT, signer, to });
    const read = T.summarizeInstructions([own], { feePayer: signer.address }).items[0];
    expect([read.trusted, read.text.includes(`token account ${to}`)]).toEqual([true, true]);
  });

  test("a USDC move names its mint when it is not USDC's mainnet mint (Sprint 29b's review, F4)", async () => {
    const { campaign, context: ctx } = await context(Currency.Usdc);
    const baker = (await generateKeyPairSigner()).address;
    const other = (await generateKeyPairSigner()).address;
    const say = async (mint: typeof other) =>
      T.summarizeInstructions([await T.buildSettleEntry({ campaign, baker, usdc: { mint } })], { context: ctx })
        .items[0];
    expect((await say(other)).text).toContain(`in mint ${other}, not USDC's mainnet mint`);
    expect((await say(USDC_MAINNET_MINT)).text).not.toContain("not USDC's mainnet mint");
  });
});
