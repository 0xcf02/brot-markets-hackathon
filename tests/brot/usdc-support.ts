/**
 * Purpose: the USDC and co-creator flows of the program's tests (Sprint 29, V5-PROGRAM-SPEC sections 5.13 and 5.14):
 *          a world with the USDC and CO_CREATOR switches on, a test mint set by `admin_set_usdc`, wallets funded with
 *          USDC in their ATAs; a USDC opening (with a co-creator when asked), a join, and every settlement step built
 *          by the SDK with its token tail.
 * Version: 0.0.2 (Sprint 29b: the payouts' escrow slots, `escrow_release`)
 * Sprint:  29 (USDC and co-creators); 29b
 *
 * Amounts are USDC units (six decimals): US$500 is 500,000,000 units. The mint lives only in LiteSVM.
 */
import { lamports, type Address, type KeyPairSigner } from "@solana/kit";

import { Currency } from "@brot/sdk/read";
import {
  buildCloseCampaign,
  buildCollectFee,
  buildEscrowRelease,
  buildJoinCampaign,
  buildOpenCampaign,
  buildSettleCreatorShare,
  buildSettleEntry,
  buildSettlePrize,
  buildSetUsdc,
} from "@brot/sdk/tx";

import { nextJoinIndex, readCampaign } from "./flows";
import { openArgs } from "./opening";
import * as P from "./program";
import { expectOk, fundedWallet, send, type World } from "./setup";
import { ataOf, createMint, setTokenAccount, tokenBalance } from "./usdc-kit";
import { switchesIx, voucherWorld, type VoucherWorld } from "./vouchers";

/** The six MVP features with USDC (bit 8) and CO_CREATOR (bit 9) on (spec section 6.1). */
export const V1_ON = 63 | 256 | 512;
/** One US$ in units. */
export const USD = 1_000_000n;

export type UsdcWorld = VoucherWorld & { mint: Address; usdc: { mint: Address } };

/**
 * A voucher world (roles, a baker) with both V1 switches on and a test mint set; the creator holds US$100,000, and the
 * fee vault one SOL above its minimum (Sprint 29b: the escrow's rent).
 */
export async function usdcWorld(features = V1_ON): Promise<UsdcWorld> {
  const w = await voucherWorld();
  expectOk(await send(w, [await switchesIx(w.admin, features)]));
  const mint = await createMint(w.client);
  expectOk(await send(w, [await buildSetUsdc({ admin: w.admin, mint })]));
  const u = { ...w, mint, usdc: { mint } };
  for (const who of [w.creator, w.baker]) await fundUsdc(u, who.address, 100_000n * USD);
  // Sprint 29b: the fee vault holds SOL above its minimum, from which it advances an escrow's rent.
  w.client.svm.airdrop(await P.feeVaultPda(), lamports(FEE_VAULT_SOL));
  return u;
}

/** The SOL a USDC world's fee vault holds above its minimum (Sprint 29b): the rent of a few escrows. */
export const FEE_VAULT_SOL = P.SOL;

/** Writes `owner`'s ATA holding `units` of the world's mint. */
export async function fundUsdc(w: World & { mint: Address }, owner: Address, units: bigint) {
  setTokenAccount(w.client, await ataOf(owner, w.mint), w.mint, owner, units);
}

/** `owner`'s ATA balance. */
export const usdcOf = async (w: UsdcWorld, owner: Address) => tokenBalance(w, await ataOf(owner, w.mint));

/** A new funded baker with `units` in its ATA. */
export async function usdcBaker(w: UsdcWorld, units = 10_000n * USD): Promise<KeyPairSigner> {
  const baker = await fundedWallet(w, 10n);
  await fundUsdc(w, baker.address, units);
  return baker;
}

/** A USDC opening of the Loaf (US$500), with a co-creator signing when one is given. */
export async function openUsdc(
  w: UsdcWorld,
  creator: KeyPairSigner = w.creator,
  co?: { signer: KeyPairSigner; shareBps: number },
  id?: bigint,
) {
  const a = openArgs(w, { maxLamports: 500n * USD, ...(id === undefined ? {} : { id }) });
  const args = {
    ...a,
    tier: a.tier ?? P.Tier.Loaf,
    kind: P.ReaderKind.PriceTouch,
    direction: P.Direction.Above,
    epoch: 0n,
    expectedParamsVersion: 0,
    currency: Currency.Usdc,
  };
  const ix = await buildOpenCampaign({ creator, args, usdc: w.usdc, coCreator: co });
  const sent = await send(w, [ix]);
  const campaign = await P.campaignPda(a.id);
  return { sent, campaign, id: a.id };
}

/** A USDC join of `amount` units on `side`, with `turbo` the most surcharge signed. */
export async function joinUsdc(
  w: UsdcWorld,
  baker: KeyPairSigner,
  campaign: Address,
  side: number,
  amount: bigint,
  turbo = 0n,
) {
  const ix = await buildJoinCampaign({
    baker,
    campaign,
    metricAccount: readCampaign(w, campaign).metric_account as Address,
    side,
    amount,
    minReturnBps: 0,
    expectedEntryTotal: await entryTotal(w, campaign, baker.address),
    joinIndex: await nextJoinIndex(w, campaign, baker.address),
    maxTurboLamports: turbo,
    usdc: w.usdc,
  });
  return send(w, [ix]);
}

async function entryTotal(w: World, campaign: Address, baker: Address): Promise<bigint> {
  const at = await P.entryPda(campaign, baker);
  const account = w.client.svm.getAccount(at);
  if (!account.exists || account.data.length === 0) return 0n;
  const view = new DataView(new Uint8Array(account.data).buffer);
  return view.getBigUint64(68, true) + view.getBigUint64(76, true);
}

/** The settlement builders with the world's mint, for a USDC campaign; `escrow` adds the escrow slots (Sprint 29b). */
export const settleEntryIx = (w: UsdcWorld, campaign: Address, baker: Address, bakerToken?: Address, escrow = false) =>
  buildSettleEntry({ campaign, baker, usdc: w.usdc, bakerToken, escrow });
export const shareIx = (
  w: UsdcWorld,
  campaign: Address,
  creator: Address,
  coCreator?: Address,
  escrow?: { creator?: boolean; coCreator?: boolean },
) => buildSettleCreatorShare({ campaign, creator, coCreator, usdc: w.usdc, escrow });
export const collectIx = (w: UsdcWorld, campaign: Address) => buildCollectFee({ campaign, usdc: w.usdc });
export const prizeIx = (w: UsdcWorld, campaign: Address, recipient: Address, escrow = false) =>
  buildSettlePrize({ campaign, recipient, usdc: w.usdc, escrow });
/** `escrow_release` of `recipient`'s escrow of `source` in the world's mint (Sprint 29b). */
export const releaseIx = (w: UsdcWorld, source: Address, recipient: Address) =>
  buildEscrowRelease({ source, recipient, mint: w.mint });
export const closeIx = (w: UsdcWorld, campaign: Address, rentPayer: Address) =>
  buildCloseCampaign({ campaign, rentPayer, question: readCampaign(w, campaign).question as Address, usdc: w.usdc });

/** The campaign's token vault and its balance. */
export const vaultToken = async (campaign: Address) => (await import("./usdc-kit")).vaultTokenPda(campaign);
export const vaultUnits = async (w: UsdcWorld, campaign: Address) => tokenBalance(w, await vaultToken(campaign));
