/**
 * Purpose: the instructions of other programs the signed-bytes summary trusts only when a path asks for them (Sprint
 *          37b's fix round, red team 2 and diff-audit DA-02): the co-signing nonce's acts, alone in their message and
 *          only for the fee payer's own nonce; its advance, first; the payer's own USDC account opened; a durable join
 *          never trusted. Filter: `bun test tests/ -t "other programs only when asked"`.
 * Version: 0.0.1
 * Sprint:  37b (the fix round)
 */
import { describe, expect, test } from "bun:test";
import {
  appendTransactionMessageInstructions,
  compileTransaction,
  createTransactionMessage,
  generateKeyPairSigner,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  type Blockhash,
  type Instruction,
} from "@solana/kit";

import { Side, USDC_MAINNET_MINT } from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import * as P from "../brot/program";

describe("other programs only when asked", () => {
  test("the nonce's System instructions are trusted only in the SDK's shapes, for the fee payer's own nonce", async () => {
    const creator = await generateKeyPairSigner();
    const message = (ixs: Instruction[]) =>
      compileTransaction(
        pipe(
          createTransactionMessage({ version: 0 }),
          (m) => setTransactionMessageFeePayerSigner(creator, m),
          (m) =>
            setTransactionMessageLifetimeUsingBlockhash(
              { blockhash: "11111111111111111111111111111111" as Blockhash, lastValidBlockHeight: 1n },
              m,
            ),
          (m) => appendTransactionMessageInstructions(ixs, m),
        ),
      ).messageBytes;
    const nonce = { allow: "nonce" as const };
    const created = await T.buildNonceCreate({ creator, rent: 1_447_680n });
    expect(T.summarizeMessage(message(created), { signer: creator.address, ...nonce }).trusted).toBe(true);
    // Only when the path asks: no ordinary summary trusts a nonce instruction (red team 2, DA-02).
    expect(T.summarizeMessage(message(created), { signer: creator.address }).trusted).toBe(false);
    const greedy = await T.buildNonceCreate({ creator, rent: T.NONCE_RENT_CAP + 1n });
    expect(T.summarizeMessage(message(greedy), nonce).trusted).toBe(false);
    const advance = await T.buildNonceAdvance({ creator });
    expect(T.summarizeMessage(message([advance]), nonce).trusted).toBe(true);
    // The advance makes a lifetime only as the first instruction.
    expect(T.summarizeMessage(message([created[1], advance]), nonce).trusted).toBe(false);
    const withdraw = await T.buildNonceWithdraw({ creator, lamports: 1_447_680n });
    expect(T.summarizeMessage(message([withdraw]), nonce).items[0].text).toContain("back to " + creator.address);
    const elsewhere = {
      ...withdraw,
      accounts: withdraw.accounts!.map((m, i) => (i === 1 ? { ...m, address: advance.accounts![1].address } : m)),
    };
    expect(T.summarizeMessage(message([elsewhere]), nonce).trusted).toBe(false);
    // The nonce's acts come alone: a join beside them is refused, and a durable join is never trusted.
    const campaign = (await generateKeyPairSigner()).address;
    const join = await T.buildJoinCampaign({
      ...{ baker: creator, campaign, metricAccount: P.BTC_USD_ACCOUNT, side: Side.Yes, minReturnBps: 0, joinIndex: 0 },
      ...{ amount: P.SOL, expectedEntryTotal: 0n },
    });
    expect(T.summarizeMessage(message([advance, join]), nonce).trusted).toBe(false);
    expect(T.summarizeMessage(message([advance, join])).trusted).toBe(false);
    expect(T.summarizeMessage(message([advance, join]), { allow: "advance" }).trusted).toBe(true);
    // Opening one's own USDC account, asked for by its path, for the fee payer only.
    const mint = USDC_MAINNET_MINT;
    const open = await T.buildOpenUsdcAccount({ owner: creator, mint });
    const asked = T.summarizeMessage(message([open]), { allow: "ata" });
    expect(asked).toMatchObject({ trusted: true, lamportsAtMost: T.TOKEN_ACCOUNT_RENT });
    expect(T.summarizeMessage(message([open])).trusted).toBe(false);
    const other = await T.buildOpenUsdcAccount({ owner: await generateKeyPairSigner(), mint });
    expect(T.summarizeMessage(message([open, other]), { allow: "ata" }).trusted).toBe(false);
  });
});
