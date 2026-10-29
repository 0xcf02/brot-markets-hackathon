/**
 * Purpose: the randomized invariants of USDC campaigns and co-creators (Sprint 29, Gate 1; V5-PROGRAM-SPEC section 8):
 *          seeded runs of USDC campaigns, a co-creator on about half of them at any split from 0 to 10,000 bps (its
 *          ends often), two to five bakers on random sides with random amounts and Turbo, a NO (a Split or a one-sided
 *          pot) or a void (a Refund). Since Sprint 29b each recipient's ATA (a baker's, the creator's, the co-creator's,
 *          a voucher's loader's) may be closed (the reserve), frozen or given away (the escrow) when its payout runs,
 *          and a USDC voucher is loaded and reclaimed between campaigns (./usdc-invariant-escrow.ts). After each
 *          campaign: no unit made or lost across every token account the run touches, escrows included (I1′); each
 *          entry paid exactly the SDK's mirror once (I8′), the creator share its two parts and nothing more (I13), held
 *          or escrowed payouts paid once; the campaign closes whatever its recipients' ATAs, every escrow is released
 *          once and closed, and the fee vault's SOL, which advanced each escrow's rent, is whole again.
 * Version: 0.0.2 (Sprint 29b: frozen and given-away recipients take the escrow; the full split; vouchers)
 * Sprint:  29 (USDC and co-creators); 29b
 */
import { describe, expect, test } from "bun:test";
import type { Address, KeyPairSigner } from "@solana/kit";

import {
  decodeCampaign,
  decodeEntry,
  entryAddress,
  entryOwed,
  SettleMode,
  splitShare,
  turboOwed,
} from "@brot/sdk/read";

import { escrowPda, lamportsOf } from "./escrow-kit";
import { BTC_PRICE, readCampaign } from "./flows";
import { resolveNo } from "./free-openings";
import { seededRandom, setBtc } from "./invariant-harness";
import * as P from "./program";
import { accountData, expectError, expectOk, fundedWallet, now, send } from "./setup";
import { ataOf, feeVaultTokenPda, tokenBalance, vaultTokenPda } from "./usdc-kit";
import { maybeSpoil, payThrough, releaseAll, voucherRound, type Run } from "./usdc-invariant-escrow";
import * as U from "./usdc-support";
import { resolveVoid, tallyAndFinalize, validityIx } from "./vouchers";

const SEED = Number(process.env.USDC_INVARIANT_SEED ?? 0x5eed_2929);
const CAMPAIGNS = Number(process.env.USDC_INVARIANT_CAMPAIGNS ?? 40);
const UNSPOILED = { spoil: undefined, restore: () => {} };

/** Every unit in the tracked token accounts. */
const units = (r: Run) => [...r.tracked].reduce((sum, at) => sum + tokenBalance(r.w, at), 0n);
/** What `wallet` holds: its ATA and its escrow of `source`. */
const holds = async (r: Run, wallet: Address, source: Address) =>
  tokenBalance(r.w, await ataOf(wallet, r.w.mint)) + tokenBalance(r.w, await escrowPda(source, wallet, r.w.mint));

async function newBaker(r: Run, funds: bigint): Promise<KeyPairSigner> {
  const baker = await U.usdcBaker(r.w, funds);
  r.tracked.add(await ataOf(baker.address, r.w.mint));
  r.total += funds;
  return baker;
}

/** Settles one baker, its ATA spoiled one time in four: exactly what the SDK's mirror owes, once. */
async function settleBaker(r: Run, campaign: Address, baker: Address) {
  const { w } = r;
  const c = decodeCampaign({ owner: P.PROGRAM_ID, data: accountData(w, campaign) });
  const entry = decodeEntry({ owner: P.PROGRAM_ID, data: accountData(w, await entryAddress(campaign, baker)) });
  const owed = entryOwed(c, entry).amount + turboOwed(c, entry);
  const before = await holds(r, baker, campaign);
  const spoiled = owed > 0n ? await maybeSpoil(r, baker, 4) : UNSPOILED;
  const build = (escrow: boolean) => U.settleEntryIx(w, campaign, baker, undefined, escrow);
  await payThrough(r, { source: campaign, recipient: baker }, spoiled, build);
  expect((await holds(r, baker, campaign)) - before).toBe(owed);
  expectError(await send(w, [await build(false)]), "AlreadySettled");
}

/** The creator share, one part's ATA spoiled one time in four: each part to its ATA or its escrow, nothing more. */
async function settleShare(r: Run, campaign: Address, share: bigint, co?: { signer: KeyPairSigner; shareBps: number }) {
  const { w, rng } = r;
  const parts = splitShare(share, co?.shareBps ?? 0);
  const [creator, coWallet] = [w.creator.address, co?.signer.address];
  const before = [await holds(r, creator, campaign), coWallet ? await holds(r, coWallet, campaign) : 0n];
  const owed = [parts.creator > 0n ? creator : null, coWallet && parts.coCreator > 0n ? coWallet : null];
  const candidates = owed.filter((x): x is Address => x !== null);
  const target = candidates.length > 0 && rng.next() < 0.25 ? rng.pick(candidates) : undefined;
  const spoiled = target ? await maybeSpoil(r, target, 1) : UNSPOILED;
  const build = (escrow: boolean) =>
    U.shareIx(w, campaign, creator, coWallet, {
      creator: escrow && target === creator,
      coCreator: escrow && target !== undefined && target === coWallet,
    });
  const other = target === creator ? parts.coCreator : parts.creator;
  await payThrough(r, { source: campaign, recipient: target ?? creator }, spoiled, build, other === 0n);
  const after = [await holds(r, creator, campaign), coWallet ? await holds(r, coWallet, campaign) : 0n];
  expect([after[0] - before[0], after[1] - before[1]]).toEqual([parts.creator, parts.coCreator]);
  expectError(await send(w, [await build(false)]), "AlreadySettled");
  const end = co?.shareBps === 0 || co?.shareBps === 10_000;
  r.reached.add(`share-${co ? (end ? "co-end" : "co") : "alone"}`);
}

async function oneCampaign(r: Run, n: number) {
  const { w, rng } = r;
  const bps = rng.next() < 0.3 ? rng.pick([0, 10_000]) : rng.int(0, 10_000);
  const co = rng.next() < 0.5 ? { signer: await fundedWallet(w, 1n), shareBps: bps } : undefined;
  if (co) {
    await U.fundUsdc(w, co.signer.address, 0n);
    r.tracked.add(await ataOf(co.signer.address, w.mint));
  }
  setBtc(w, BTC_PRICE, now(w.client) - 5n);
  const opened = await U.openUsdc(w, w.creator, co);
  expectOk(opened.sent);
  const { campaign } = opened;
  r.tracked.add(await U.vaultToken(campaign));
  const bakers: KeyPairSigner[] = [];
  for (let i = rng.int(2, 5); i > 0; i--) {
    const baker = await newBaker(r, 5_000n * U.USD);
    const amount = rng.big(U.USD, 2_000n * U.USD);
    const turbo = rng.next() < 0.4 ? (amount * 500n) / 10_000n : 0n;
    expectOk(await U.joinUsdc(w, baker, campaign, rng.pick([P.Side.Yes, P.Side.No]), amount, turbo));
    bakers.push(baker);
  }
  const voided = rng.next() < 0.25;
  if (voided) await resolveVoid(w, campaign);
  else await resolveNo(w, campaign);
  await tallyAndFinalize(
    w,
    campaign,
    bakers.map((b) => b.address),
  );
  const c = readCampaign(w, campaign);
  r.reached.add(`mode-${SettleMode[c.settle_mode as number]}${co ? "-co" : ""}`);
  for (const baker of bakers) await settleBaker(r, campaign, baker.address);
  const share = c.creator_share as bigint;
  if (c.settle_mode === SettleMode.Split && share > 0n) await settleShare(r, campaign, share, co);
  expectOk(await send(w, [await U.collectIx(w, campaign)]));
  // The prize comes back outside a Split: the creator's ATA spoiled one time in three then.
  const prizeBack = c.settle_mode !== SettleMode.Split;
  const prize = prizeBack ? await maybeSpoil(r, w.creator.address, 3) : UNSPOILED;
  const build = (escrow: boolean) => U.prizeIx(w, campaign, w.creator.address, escrow);
  await payThrough(r, { source: campaign, recipient: w.creator.address }, prize, build);
  // The campaign closes whatever its recipients' ATAs: nothing waits on a frozen or given-away wallet.
  expectOk(await send(w, [await U.closeIx(w, campaign, c.rent_payer as Address)]));
  expect(w.client.svm.getAccount(await U.vaultToken(campaign)).exists).toBe(false);
  if (rng.next() < 0.3) {
    r.tracked.add(await vaultTokenPda(await P.voucherPda(w.baker.address, BigInt(n))));
    await voucherRound(r, w.baker.address, BigInt(n));
  }
  expect(units(r)).toBe(r.total);
  await releaseAll(r);
  expect(units(r)).toBe(r.total);
}

describe("Gate 1: randomized USDC campaigns", () => {
  test(`seed ${SEED}: ${CAMPAIGNS} campaigns keep every unit, pay each payee once and close, escrows released`, async () => {
    const w = await U.usdcWorld();
    expectOk(await send(w, [await validityIx(w.admin, 86_400)]));
    const run: Run = { w, rng: seededRandom(SEED), tracked: new Set(), total: 0n, reached: new Set(), pending: [] };
    for (const who of [w.creator, w.baker, w.voucherAuthority]) run.tracked.add(await ataOf(who.address, w.mint));
    run.tracked.add(await feeVaultTokenPda(w.mint));
    run.total = units(run);
    const feeVault = await P.feeVaultPda();
    const sol = lamportsOf(w, feeVault);
    for (let i = 0; i < CAMPAIGNS; i++) {
      await oneCampaign(run, i);
      expect(lamportsOf(w, feeVault)).toBe(sol);
    }
    const must = [
      "mode-Split",
      "mode-Refund",
      "reserve-closed",
      "escrow-frozen",
      "escrow-given",
      "voucher",
      "share-co",
    ];
    for (const m of must) expect([m, [...run.reached].some((x) => x.startsWith(m))]).toEqual([m, true]);
  }, 600_000);
});
