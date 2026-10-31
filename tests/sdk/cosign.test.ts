/**
 * Purpose: the co-created opening (path B; V5-PROGRAM-SPEC section 5.14, Sprint 37b) end to end against the program's
 *          state, with no server between the two signers: the creator's co-signing nonce created, the opening prepared
 *          on it (the KOL's 70% by default), signed by the creator alone, carried as text, read back, reviewed by the
 *          KOL (its summary read-only, the creator's signature, the nonce current, the simulation), signed by the KOL
 *          and landed; a replayed or tampered payload refused; the nonce's four System instructions trusted only in
 *          the SDK's shapes. Filter: `bun test tests/ -t "a co-created opening"`.
 * Version: 0.0.1
 * Sprint:  37b (the co-creator opening, switched off)
 */
import { afterEach, describe, expect, test } from "bun:test";
import {
  appendTransactionMessageInstructions,
  compileTransaction,
  createSolanaRpc,
  createTransactionMessage,
  generateKeyPairSigner,
  partiallySignTransaction,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransaction,
  type Blockhash,
  type Instruction,
  type KeyPairSigner,
} from "@solana/kit";

import { Currency, ReaderKind } from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import { BTC_PRICE, readCampaign } from "../brot/flows";
import * as P from "../brot/program";
import { expectOk, fundedWallet, now, rentFor, send } from "../brot/setup";
import { USD, usdcWorld, type UsdcWorld } from "../brot/usdc-support";
import { startFakeRpc, type FakeRpc } from "./fake-rpc";
import { ready } from "./prepared";

let rpc: FakeRpc | null = null;
afterEach(() => rpc?.close());

const nonceOf = async (w: UsdcWorld) => {
  const account = await T.cosignNonceAddress(w.creator.address);
  const raw = w.client.svm.getAccount(account);
  const state = raw.exists ? T.decodeNonce({ owner: raw.programAddress, data: raw.data }) : null;
  return { account, state };
};

async function proposal(w: UsdcWorld, co: KeyPairSigner) {
  expectOk(await send(w, await T.buildNonceCreate({ creator: w.creator, rent: rentFor(w, T.NONCE_ACCOUNT_LEN) })));
  const { account, state } = await nonceOf(w);
  expect(state?.authority).toBe(w.creator.address);
  const choice = {
    ...{ kind: ReaderKind.PriceTouch, feedId: P.BTC_USD_FEED_ID, target: (BTC_PRICE * 12n) / 10n },
    ...{ deadlineAt: now(w.client) + 7n * P.DAY, tier: P.Tier.Loaf, currency: Currency.Usdc },
    coCreator: { address: co.address, shareBps: 7_000 },
  };
  const prepared = ready(
    await T.prepareOpenCampaign({
      rpc: createSolanaRpc(rpc!.url),
      creator: w.creator,
      choice,
      nonce: { account, value: state!.value },
    }),
  );
  const half = await partiallySignTransaction([w.creator.keyPair], prepared.transaction);
  return { prepared, payload: T.encodeCoSign(half) };
}

describe("a co-created opening", () => {
  test("signed by the creator, carried as text, reviewed and signed by the KOL, landed with the 70/30 split", async () => {
    const w = await usdcWorld();
    rpc = startFakeRpc(w);
    const co = await fundedWallet(w, 1n);
    const { prepared, payload } = await proposal(w, co);
    expect(prepared.summary.lines[1]).toContain("Advance the co-signing nonce");
    expect(payload.startsWith(T.COSIGN_PREFIX)).toBe(true);
    const back = T.decodeCoSign(payload)!;
    expect(back.messageBytes).toEqual(prepared.transaction.messageBytes);
    const review = await T.reviewCoSign({ rpc: createSolanaRpc(rpc.url), transaction: back, cosigner: co.address });
    expect(review).toMatchObject({ ok: true, creatorSigned: true, nonceCurrent: true });
    expect(review.summary.lines[1]).toBe(
      `You sign as ${co.address}, read-only: nothing can leave your wallet; ${w.creator.address} pays what this message costs`,
    );
    expect(review.summary.lines.join(" ")).toContain(`with co-creator ${co.address}, who signs too and takes 7000 bps`);
    const full = await signTransaction([co.keyPair], back);
    expect(w.client.svm.sendTransaction(full).toString()).not.toContain("err");
    const stored = readCampaign(w, await P.campaignPda(prepared.id));
    expect(stored).toMatchObject({ currency: Currency.Usdc, co_creator: co.address, co_creator_share_bps: 7_000 });
    expect(stored.opening_paid_lamports).toBe(500n * USD);
    // Landed once: the nonce moved on, so the same payload is now refused before any signature.
    const again = await T.reviewCoSign({ rpc: createSolanaRpc(rpc.url), transaction: back, cosigner: co.address });
    expect(again).toMatchObject({ ok: false, nonceCurrent: false, simulation: null });
  });

  test("a payload changed after the creator signed, or read by another wallet, is refused", async () => {
    const w = await usdcWorld();
    rpc = startFakeRpc(w);
    const co = await fundedWallet(w, 1n);
    const { payload } = await proposal(w, co);
    const back = T.decodeCoSign(payload)!;
    const bytes = new Uint8Array(back.messageBytes);
    bytes[bytes.length - 1] ^= 1;
    const tampered = { ...back, messageBytes: bytes as unknown as typeof back.messageBytes };
    const changed = await T.reviewCoSign({
      rpc: createSolanaRpc(rpc.url),
      transaction: tampered,
      cosigner: co.address,
    });
    expect(changed.ok).toBe(false);
    expect(changed.creatorSigned).toBe(false);
    const stranger = (await generateKeyPairSigner()).address;
    const other = await T.reviewCoSign({ rpc: createSolanaRpc(rpc.url), transaction: back, cosigner: stranger });
    expect(other.ok).toBe(false);
    expect(other.summary.lines[1]).toBe(`${stranger} does not sign this message: do not sign`);
    expect(T.decodeCoSign("b2." + payload.slice(3))).toBeNull();
    expect(T.decodeCoSign(payload + "!")).toBeNull();
  });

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
    const created = await T.buildNonceCreate({ creator, rent: 1_447_680n });
    expect(T.summarizeMessage(message(created), { signer: creator.address }).trusted).toBe(true);
    const greedy = await T.buildNonceCreate({ creator, rent: T.NONCE_RENT_CAP + 1n });
    expect(T.summarizeMessage(message(greedy)).trusted).toBe(false);
    const advance = await T.buildNonceAdvance({ creator });
    expect(T.summarizeMessage(message([advance])).trusted).toBe(true);
    // The advance makes a lifetime only as the first instruction.
    expect(T.summarizeMessage(message([created[1], advance])).trusted).toBe(false);
    const withdraw = await T.buildNonceWithdraw({ creator, lamports: 1_447_680n });
    expect(T.summarizeMessage(message([withdraw])).items[0].text).toContain("back to " + creator.address);
    const elsewhere = {
      ...withdraw,
      accounts: withdraw.accounts!.map((m, i) => (i === 1 ? { ...m, address: advance.accounts![1].address } : m)),
    };
    expect(T.summarizeMessage(message([elsewhere])).trusted).toBe(false);
  });
});
