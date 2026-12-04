/**
 * Purpose: the co-created opening (path B; V5-PROGRAM-SPEC section 5.14, Sprint 37b) end to end against the program's
 *          state, with no server between the two signers: the creator's co-signing nonce created, the opening prepared
 *          on it (the KOL's 70% by default), signed by the creator alone, carried as text, read back, reviewed by the
 *          KOL (its summary read-only, the creator's signature, the nonce current, the simulation), signed by the KOL
 *          and landed; a replayed or tampered payload refused; the nonce's four System instructions trusted only in
 *          the SDK's shapes. Filter: `bun test tests/ -t "a co-created opening"`.
 * Version: 0.0.2 (Sprint 45's fix round: a gold proposal reviewed outside P-1c's window is untimely on devnet)
 * Sprint:  37b (the co-creator opening, switched off); 45
 */
import { afterEach, describe, expect, test } from "bun:test";
import { isFailedTransaction } from "@solana/kit-plugin-litesvm";
import {
  appendTransactionMessageInstructions,
  compileTransaction,
  createSolanaRpc,
  createTransactionMessage,
  generateKeyPairSigner,
  createNoopSigner,
  partiallySignTransaction,
  setTransactionMessageLifetimeUsingDurableNonce,
  type Nonce,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransaction,
  type Blockhash,
  type Instruction,
  type KeyPairSigner,
} from "@solana/kit";

import { Currency, ReaderKind, Side, USDC_MAINNET_MINT } from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import { BTC_PRICE, readCampaign } from "../brot/flows";
import * as P from "../brot/program";
import { utc, xauAccount, XAU_FEED_ID } from "../brot/p1-support";
import { expectOk, fundedWallet, now, rentFor, send, setPriceAccount, setTime } from "../brot/setup";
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

async function proposal(w: UsdcWorld, co: KeyPairSigner, over: Record<string, unknown> = {}) {
  expectOk(await send(w, await T.buildNonceCreate({ creator: w.creator, rent: rentFor(w, T.NONCE_ACCOUNT_LEN) })));
  const { account, state } = await nonceOf(w);
  expect(state?.authority).toBe(w.creator.address);
  const choice = {
    ...{ kind: ReaderKind.PriceTouch, feedId: P.BTC_USD_FEED_ID, target: (BTC_PRICE * 12n) / 10n },
    ...{ deadlineAt: now(w.client) + 7n * P.DAY, tier: P.Tier.Loaf, currency: Currency.Usdc },
    coCreator: { address: co.address, shareBps: 7_000 },
    ...over,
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
    expect(review).toMatchObject({ ok: true, creatorSigned: true, nonceCurrent: true, timely: true });
    expect(review.opening).toMatchObject({ coCreatorShareBps: 7_000, currency: Currency.Usdc, tier: P.Tier.Loaf });
    expect(review.summary.lines[1]).toBe(
      `You sign as ${co.address}, read-only, as the co-creator of the one opening below and nothing else: nothing can leave your wallet; ${w.creator.address} pays what this message costs`,
    );
    expect(review.summary.lines.join(" ")).toContain(`with co-creator ${co.address}, who signs too and takes 7000 bps`);
    const full = await signTransaction([co.keyPair], back);
    expect(isFailedTransaction(w.client.svm.sendTransaction(full))).toBe(false);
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
    expect(other.summary.lines[1]).toBe(`The opening does not name ${stranger} as its co-creator: do not sign`);
    expect(other.opening).toBeNull();
    expect(T.decodeCoSign("b2." + payload.slice(3))).toBeNull();
    expect(T.decodeCoSign(payload + "!")).toBeNull();
  });

  test("the co-signer is offered only path B's one shape: a cancel, a team act or an extra act is refused", async () => {
    const w = await usdcWorld();
    rpc = startFakeRpc(w);
    const co = await fundedWallet(w, 1n);
    const { prepared } = await proposal(w, co);
    const nonce = await nonceOf(w);
    const sign = async (ixs: Instruction[]) => {
      const message = pipe(
        createTransactionMessage({ version: 0 }),
        (m) => setTransactionMessageFeePayerSigner(w.creator, m),
        (m) =>
          setTransactionMessageLifetimeUsingDurableNonce(
            {
              nonce: nonce.state!.value as Nonce,
              nonceAccountAddress: nonce.account,
              nonceAuthorityAddress: w.creator.address,
            },
            m,
          ),
        (m) => appendTransactionMessageInstructions(ixs, m),
      );
      return partiallySignTransaction([w.creator.keyPair], compileTransaction(message));
    };
    const kol = createNoopSigner(co.address);
    const review = (transaction: Awaited<ReturnType<typeof sign>>) =>
      T.reviewCoSign({ rpc: createSolanaRpc(rpc!.url), transaction, cosigner: co.address });
    const cancel = await T.buildCreatorCancelCampaign({ canceller: kol, campaign: await P.campaignPda(prepared.id) });
    const cancelled = await review(await sign([cancel]));
    expect(cancelled).toMatchObject({ ok: false, opening: null, simulation: null });
    expect(cancelled.summary.lines[1]).toBe("This message's act is CreatorCancelCampaign, not an opening: do not sign");
    const team = await review(await sign([await T.buildPauseEntries({ teamMember: kol })]));
    expect(team).toMatchObject({ ok: false, opening: null });
    const opening = prepared.message.instructions.find((i) => i.programAddress === P.PROGRAM_ID)!;
    const extra = await review(await sign([opening, cancel]));
    expect(extra.summary.lines[1]).toBe(
      "This message holds something besides one opening of this program: do not sign",
    );
    const both = await review(await sign([cancel, opening]));
    expect(both.ok).toBe(false);
  });

  test("an opening that would land too close to its deadline is refused to the co-signer", async () => {
    const w = await usdcWorld();
    rpc = startFakeRpc(w);
    const co = await fundedWallet(w, 1n);
    const { payload } = await proposal(w, co);
    const a = { rpc: createSolanaRpc(rpc.url), transaction: T.decodeCoSign(payload)!, cosigner: co.address };
    const first = await T.reviewCoSign(a);
    expect(first.timely).toBe(true);
    setTime(w.client, first.opening!.deadlineAt - 60n);
    const late = await T.reviewCoSign(a);
    expect(late).toMatchObject({ ok: false, timely: false, simulation: null });
  });

  test("a gold proposal reviewed in the window's last minute is untimely on every cluster (Sprint 45, I-1; Sprint 56: the mainnet cluster too)", async () => {
    const w = await usdcWorld();
    rpc = startFakeRpc(w);
    const gold = { feedId: XAU_FEED_ID };
    const clockAt = async (t: bigint) => {
      setTime(w.client, t);
      setPriceAccount(w.client, await xauAccount(), "pyth-btc-usd-devnet", { publishTime: t - 5n, ...gold });
    };
    await clockAt(utc(0, 12));
    const co = await fundedWallet(w, 1n);
    const { payload } = await proposal(w, co, { feedId: XAU_FEED_ID, deadlineAt: utc(2, 12) });
    const a = { rpc: createSolanaRpc(rpc.url), transaction: T.decodeCoSign(payload)!, cosigner: co.address };
    expect((await T.reviewCoSign(a)).timely).toBe(true);
    await clockAt(utc(1, 19, 59, 30));
    expect(await T.reviewCoSign(a)).toMatchObject({ ok: false, timely: false, chainNow: utc(1, 19, 59, 30) });
    expect((await T.reviewCoSign({ ...a, cluster: "mainnet" })).timely).toBe(false); // the SDK holds the window on every cluster [FD 2026-12-04]
  });
});
