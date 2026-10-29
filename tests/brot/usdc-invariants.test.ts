/**
 * Purpose: the randomized invariants of USDC campaigns and co-creators (Sprint 29, Gate 1; V5-PROGRAM-SPEC section 8):
 *          seeded runs of USDC campaigns, a co-creator on about half of them at a random split, two to five bakers on
 *          random sides with random amounts and Turbo, a NO (a Split or a one-sided pot) or a void (a Refund), random
 *          bakers' ATAs frozen or closed at settlement (the reserve path), every step through the SDK's builders. After
 *          each campaign: every unit is where it should be (no unit made or lost across all token accounts, I1′ at
 *          close), each entry is paid exactly what the SDK's mirror owes it, once (I8′; a held payout paid once when the
 *          account can take it, never twice), the creator share is its two parts and nothing more (I13), and the
 *          campaign closes with its token vault.
 * Version: 0.0.1
 * Sprint:  29 (USDC and co-creators)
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

import { BTC_PRICE, readCampaign } from "./flows";
import { resolveNo } from "./free-openings";
import { seededRandom, setBtc, type Rng } from "./invariant-harness";
import * as P from "./program";
import { accountData, expectError, expectOk, fundedWallet, now, send } from "./setup";
import { ataOf, closeTokenAccount, feeVaultTokenPda, setTokenAccount, setTokenState, tokenBalance } from "./usdc-kit";
import * as U from "./usdc-support";
import { resolveVoid, tallyAndFinalize } from "./vouchers";

const SEED = Number(process.env.USDC_INVARIANT_SEED ?? 0x5eed_2929);
const CAMPAIGNS = Number(process.env.USDC_INVARIANT_CAMPAIGNS ?? 40);

type Run = { w: U.UsdcWorld; rng: Rng; tracked: Set<Address>; total: bigint; reached: Set<string> };

/** Every unit in the tracked token accounts. */
const units = (r: Run) => [...r.tracked].reduce((sum, at) => sum + tokenBalance(r.w, at), 0n);

async function newBaker(r: Run, funds: bigint): Promise<KeyPairSigner> {
  const baker = await U.usdcBaker(r.w, funds);
  r.tracked.add(await ataOf(baker.address, r.w.mint));
  r.total += funds;
  return baker;
}

/** Settles one baker, its ATA frozen or closed one time in four: held back first, then paid once when restored. */
async function settleBaker(r: Run, campaign: Address, baker: Address) {
  const { w, rng } = r;
  const c = decodeCampaign({ owner: P.PROGRAM_ID, data: accountData(w, campaign) });
  const entry = decodeEntry({ owner: P.PROGRAM_ID, data: accountData(w, await entryAddress(campaign, baker)) });
  const owed = entryOwed(c, entry).amount + turboOwed(c, entry);
  const ata = await ataOf(baker, w.mint);
  const before = tokenBalance(w, ata);
  if (owed > 0n && rng.next() < 0.25) {
    const closed = rng.next() < 0.5;
    if (closed) closeTokenAccount(w, ata);
    else setTokenState(w, ata, 2);
    const held = expectOk(await send(w, [await U.settleEntryIx(w, campaign, baker)]));
    expect(held.events.find((e) => e.name === "PayoutReserved")?.data).toMatchObject({
      amount: owed,
      recipient: baker,
    });
    if (closed) setTokenAccount(w.client, ata, w.mint, baker, before);
    else setTokenState(w, ata, 1);
    r.reached.add(closed ? "reserve-closed" : "reserve-frozen");
  }
  expectOk(await send(w, [await U.settleEntryIx(w, campaign, baker)]));
  expect(tokenBalance(w, ata) - before).toBe(owed);
  expectError(await send(w, [await U.settleEntryIx(w, campaign, baker)]), "AlreadySettled");
}

async function oneCampaign(r: Run) {
  const { w, rng } = r;
  const co = rng.next() < 0.5 ? { signer: await fundedWallet(w, 1n), shareBps: rng.int(1, 9_999) } : undefined;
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
  if (c.settle_mode === SettleMode.Split && share > 0n) {
    const parts = splitShare(share, co?.shareBps ?? 0);
    const mine = U.usdcOf(w, w.creator.address);
    const before = [await mine, co ? tokenBalance(w, await ataOf(co.signer.address, w.mint)) : 0n];
    expectOk(await send(w, [await U.shareIx(w, campaign, w.creator.address, co?.signer.address)]));
    const after = [
      await U.usdcOf(w, w.creator.address),
      co ? tokenBalance(w, await ataOf(co.signer.address, w.mint)) : 0n,
    ];
    expect([after[0] - before[0], after[1] - before[1]]).toEqual([parts.creator, parts.coCreator]);
  }
  expectOk(await send(w, [await U.collectIx(w, campaign)]));
  expectOk(await send(w, [await U.prizeIx(w, campaign, w.creator.address)]));
  expectOk(await send(w, [await U.closeIx(w, campaign, c.rent_payer as Address)]));
  expect(w.client.svm.getAccount(await U.vaultToken(campaign)).exists).toBe(false);
  expect(units(r)).toBe(r.total);
}

describe("Gate 1: randomized USDC campaigns", () => {
  test(`seed ${SEED}: ${CAMPAIGNS} campaigns keep every unit and pay each payee once`, async () => {
    const w = await U.usdcWorld();
    const run: Run = { w, rng: seededRandom(SEED), tracked: new Set(), total: 0n, reached: new Set() };
    for (const who of [w.creator, w.baker]) run.tracked.add(await ataOf(who.address, w.mint));
    run.tracked.add(await feeVaultTokenPda());
    run.total = units(run);
    for (let i = 0; i < CAMPAIGNS; i++) await oneCampaign(run);
    for (const must of ["mode-Split", "mode-Refund", "reserve-frozen", "reserve-closed"])
      expect([...run.reached].some((x) => x.startsWith(must))).toBe(true);
  }, 600_000);
});
