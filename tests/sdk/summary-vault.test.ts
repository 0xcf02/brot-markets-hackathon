/**
 * Purpose: the summary's defence in depth on a USDC move (Sprint 29's open item 9, diff-audit I-4 and I-5; Sprint 37b):
 *          the tail's third slot derived from the bytes (the campaign's token vault, a voucher's or a SealedFee's token
 *          account, the fee vault's per mint), a swapped one never trusted; the synchronous search equal to Kit's; a
 *          co-creator who pays the fee refused with its reason; a USDC payout said in USDC, nothing from the signer.
 *          Filter: `bun test tests/ -t "the USDC tail's third slot"`.
 * Version: 0.0.1
 * Sprint:  37b (the SDK in USDC, switched off)
 */
import { describe, expect, test } from "bun:test";
import {
  AccountRole,
  appendTransactionMessageInstruction,
  compileTransaction,
  createTransactionMessage,
  generateKeyPairSigner,
  getAddressEncoder,
  getProgramDerivedAddress,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  type Address,
  type Blockhash,
  type Instruction,
} from "@solana/kit";

import { Currency, PROGRAM_ID, Side, USDC_MAINNET_MINT, decodeCampaign } from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import { openedCampaign } from "../brot/flows";
import { openArgs, openingWorld } from "../brot/opening";
import * as P from "../brot/program";
import { accountData } from "../brot/setup";

const usdc = { mint: USDC_MAINNET_MINT };
const USD = 1_000_000n;
const utf8 = (text: string) => new Uint8Array([...text].map((c) => c.charCodeAt(0)));

/** `ix` with its account at `index` replaced by `to`, same role. */
const swapped = (ix: Instruction, index: number, to: Address): Instruction => ({
  ...ix,
  accounts: ix.accounts!.map((m, i) => (i === index ? { ...m, address: to } : m)),
});

async function usdcCampaign() {
  const w = await openingWorld();
  const { campaign } = await openedCampaign(w, w.creator);
  const stored = {
    ...decodeCampaign({ owner: P.PROGRAM_ID, data: accountData(w, campaign) }),
    currency: Currency.Usdc,
  };
  return { w, campaign, context: { campaigns: new Map([[campaign as string, stored]]) } };
}

describe("the USDC tail's third slot", () => {
  test("the synchronous search finds the address Kit's search finds, for 24 holders and a mint", async () => {
    for (let i = 0; i < 24; i++) {
      const holder = (await generateKeyPairSigner()).address;
      const [kit] = await getProgramDerivedAddress({
        programAddress: PROGRAM_ID,
        seeds: [utf8("vault_token"), getAddressEncoder().encode(holder)],
      });
      expect(T.findPdaSync([utf8("vault_token"), new Uint8Array(getAddressEncoder().encode(holder))])).toBe(kit);
    }
  });

  test("a USDC join whose third slot is not the campaign's token vault is never trusted", async () => {
    const { w, campaign, context } = await usdcCampaign();
    const baker = await generateKeyPairSigner();
    const ix = await T.buildJoinCampaign({
      ...{ baker, campaign, metricAccount: P.BTC_USD_ACCOUNT, side: Side.Yes, minReturnBps: 0, joinIndex: 0 },
      ...{ amount: 5n * USD, expectedEntryTotal: 0n, usdc },
    });
    expect(T.summarizeInstructions([ix], { context }).trusted).toBe(true);
    const own = ix.accounts!.length - 4 + 2; // the tail's third slot
    const other = await T.ataAddress(w.creator.address, usdc.mint);
    const read = T.summarizeInstructions([swapped(ix, own, other)], { context });
    expect(read.trusted).toBe(false);
    expect(read.lines[0]).toContain("the token tail's third account is not the holder's token vault");
  });

  test("the sweep's third slot is the fee vault's token account of the tail's mint", async () => {
    const recipient = (await generateKeyPairSigner()).address;
    const ix = await T.buildSweepFees({ feeRecipient: recipient, usdc } as never);
    expect(T.summarizeInstructions([ix]).trusted).toBe(true);
    const third = ix.accounts!.findIndex((m) => m.address === usdc.mint) + 1;
    const read = T.summarizeInstructions([swapped(ix, third, recipient)]);
    expect(read.trusted).toBe(false);
    expect(read.lines[0]).toContain("the fee vault's token account for this mint");
  });

  test("a USDC payout is said in USDC, from the campaign's token vault, nothing from the signer", async () => {
    const { campaign, context } = await usdcCampaign();
    const baker = (await generateKeyPairSigner()).address;
    const ix = await T.buildSettleEntry({ campaign, baker, usdc } as never);
    const item = T.summarizeInstructions([ix], { context }).items[0];
    expect(item.trusted).toBe(true);
    expect(item.text).toContain("in USDC, from the campaign's token vault to the baker's USDC account");
    expect(item.text).toContain("nothing leaves the signing wallet but the network fee");
    expect(item).toMatchObject({ lamportsAtMost: 0n, unitsAtMost: 0n });
  });

  test("a co-creator who is also the fee payer is refused, with its reason (I-5 kept)", async () => {
    const w = await openingWorld();
    const co = await generateKeyPairSigner();
    const kind = { tier: P.Tier.Loaf, kind: P.ReaderKind.PriceTouch, direction: P.Direction.Above, epoch: 0n };
    const args = {
      ...openArgs(w),
      ...kind,
      expectedParamsVersion: 0,
      currency: Currency.Usdc,
      maxLamports: 500n * USD,
    };
    const ix = await T.buildOpenCampaign({
      creator: w.creator,
      args,
      usdc,
      coCreator: { signer: co, shareBps: 7_000 },
    });
    const message = (payer: typeof co) =>
      pipe(
        createTransactionMessage({ version: 0 }),
        (m) => setTransactionMessageFeePayerSigner(payer, m),
        (m) =>
          setTransactionMessageLifetimeUsingBlockhash(
            { blockhash: "11111111111111111111111111111111" as Blockhash, lastValidBlockHeight: 1n },
            m,
          ),
        (m) => appendTransactionMessageInstruction(ix, m),
      );
    expect(T.summarizeMessage(compileTransaction(message(w.creator)).messageBytes).trusted).toBe(true);
    const read = T.summarizeMessage(compileTransaction(message(co)).messageBytes);
    expect(read.trusted).toBe(false);
    expect(read.lines.join(" ")).toContain("the co-creator signs writable, as a fee payer does");
    expect(AccountRole.WRITABLE_SIGNER).toBe(3);
  });
});
