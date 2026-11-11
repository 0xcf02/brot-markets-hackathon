/**
 * Purpose: the refusals of USDC and the co-creator on the binary (Sprint 29, V5-PROGRAM-SPEC sections 5.13, 5.14 and
 *          7), each with its own error and moving nothing: the switches off, the mint of the right shape (set or
 *          changed, Sprint 29b), the mint needed, a token tail refused on a SOL campaign and required on a USDC one, the
 *          tail's token program and mint, a currency byte naming none, a voucher of another currency, and the
 *          co-creator's split (0 to 10,000 bps since Sprint 29b), signature and who it may be. The host's are in
 *          programs/brot-markets/tests/usdc_rules.rs and co_creator_rules.rs.
 * Version: 0.0.2 (Sprint 29b: the mint changeable; the full split)
 * Sprint:  29 (USDC and co-creators); 29b
 */
import { describe, expect, test } from "bun:test";
import { AccountRole, type Instruction } from "@solana/kit";

import { Currency } from "@brot/sdk/read";
import { buildJoinCampaign, buildJoinWithVoucher, buildOpenCampaign, buildSetUsdc } from "@brot/sdk/tx";

import { openedCampaign, readCampaign, readConfig } from "./flows";
import { openArgs } from "./opening";
import * as P from "./program";
import { expectError, expectOk, fundedWallet, send } from "./setup";
import { createMint, TOKEN_2022 } from "./usdc-kit";
import { joinUsdc, openUsdc, USD, usdcWorld, V1_ON } from "./usdc-support";
import { load, switchesIx, voucherWorld } from "./vouchers";

/** The Loaf in USDC, at most US$500. */
const usdcArgs = (w: Parameters<typeof openArgs>[0]) => {
  const a = openArgs(w, { maxLamports: 500n * USD });
  const kind = { tier: P.Tier.Loaf, kind: P.ReaderKind.PriceTouch, direction: P.Direction.Above, epoch: 0n };
  return { ...a, ...kind, expectedParamsVersion: 0, currency: Currency.Usdc };
};

/** `ix` with account `index` swapped for `address`. */
const swapped = (ix: Instruction, index: number, address: string): Instruction => ({
  ...ix,
  accounts: ix.accounts!.map((a, i) => (i === index ? { ...a, address: address as never } : a)),
});

describe("USDC and the co-creator refuse what they must, each with its own error", () => {
  test("the switches: a USDC opening with USDC off, a co-creator with CO_CREATOR off (FeatureDisabled)", async () => {
    const w = await usdcWorld(63);
    expectError((await openUsdc(w)).sent, "FeatureDisabled");
    expectOk(await send(w, [await switchesIx(w.admin, 63 | 256)]));
    const co = { signer: await fundedWallet(w, 1n), shareBps: 3_000 };
    expectError((await openUsdc(w, w.creator, co)).sent, "FeatureDisabled");
    expectOk(await send(w, [await switchesIx(w.admin, V1_ON)]));
    expectOk((await openUsdc(w, w.creator, co)).sent);
  });

  test("the mint: set or changed by the admin, a classic mint of six decimals, needed before a USDC opening", async () => {
    const w = await voucherWorld();
    expectOk(await send(w, [await switchesIx(w.admin, V1_ON)]));
    const args = usdcArgs(w);
    const usdc = { mint: await createMint(w.client) };
    expectError(await send(w, [await buildOpenCampaign({ creator: w.creator, args, usdc })]), "UsdcNotSet");
    expectError(await send(w, [await buildSetUsdc({ admin: w.creator, mint: usdc.mint })]), "NotAdmin");
    const nine = await createMint(w.client, 9);
    expectError(await send(w, [await buildSetUsdc({ admin: w.admin, mint: nine })]), "UsdcMintInvalid");
    const t22 = await createMint(w.client, 6, TOKEN_2022);
    expectError(await send(w, [await buildSetUsdc({ admin: w.admin, mint: t22 })]), "UsdcMintInvalid");
    const setUsdc = await buildSetUsdc({ admin: w.admin, mint: usdc.mint });
    expectError(await send(w, [swapped(setUsdc, 5, TOKEN_2022)]), "TokenAccountMismatch");
    expectOk(await send(w, [setUsdc]));
    expect((await readConfig(w)).usdc_mint).toBe(usdc.mint);
    // Sprint 29b: the mint changes, to a new one and back; a mint of the wrong shape is still refused.
    expectError(await send(w, [await buildSetUsdc({ admin: w.admin, mint: nine })]), "UsdcMintInvalid");
    const second = await createMint(w.client);
    expectOk(await send(w, [await buildSetUsdc({ admin: w.admin, mint: second })]));
    expect((await readConfig(w)).usdc_mint).toBe(second);
    expectOk(await send(w, [await buildSetUsdc({ admin: w.admin, mint: usdc.mint })]));
    expect((await readConfig(w)).usdc_mint).toBe(usdc.mint);
  });

  test("the tail: refused on a SOL campaign, required and exact on a USDC one, its program and mint checked", async () => {
    const w = await usdcWorld();
    const sol = await openedCampaign(w, w.creator);
    const metricAccount = readCampaign(w, sol.campaign).metric_account as never;
    const base = { baker: w.baker, campaign: sol.campaign, metricAccount, side: P.Side.Yes, amount: USD };
    const solJoin = { ...base, minReturnBps: 0, expectedEntryTotal: 0n, joinIndex: 0 };
    expectError(await send(w, [await buildJoinCampaign({ ...solJoin, usdc: w.usdc })]), "TokenTailNotExpected");
    const { campaign } = await openUsdc(w);
    const usdcJoin = { ...solJoin, campaign };
    const bare = await buildJoinCampaign(usdcJoin);
    expectError(await send(w, [bare]), "TokenTailMissing");
    const full = await buildJoinCampaign({ ...usdcJoin, usdc: w.usdc });
    const listed = bare.accounts!.length;
    expectError(await send(w, [swapped(full, listed, TOKEN_2022)]), "TokenAccountMismatch");
    const otherMint = await createMint(w.client);
    expectError(await send(w, [swapped(full, listed + 1, otherMint)]), "TokenAccountMismatch");
    const extra = { ...full, accounts: [...full.accounts!, { address: otherMint, role: AccountRole.READONLY }] };
    expectError(await send(w, [extra]), "TokenTailNotExpected");
    expectOk(await send(w, [full]));
  });

  test("a currency byte that names none (CurrencyUnknown); a SOL voucher on a USDC campaign (CurrencyMismatch)", async () => {
    const w = await usdcWorld();
    const args = usdcArgs(w);
    const ix = await buildOpenCampaign({ creator: w.creator, args, usdc: w.usdc });
    const data = Uint8Array.from(ix.data!);
    data[88] = 2;
    expectError(await send(w, [{ ...ix, data }]), "CurrencyUnknown");
    const { campaign } = await openUsdc(w);
    expectOk(await load(w, w.voucherAuthority, w.baker.address, 5n * USD));
    const spend = await buildJoinWithVoucher({
      ...{ baker: w.baker, campaign, metricAccount: P.BTC_USD_ACCOUNT, nonce: 0n },
      ...{ loader: w.voucherAuthority.address, side: P.Side.Yes, minReturnBps: 0, expectedEntryTotal: 0n },
      ...{ joinIndex: 0, usdc: w.usdc },
    });
    expectError(await send(w, [spend]), "CurrencyMismatch");
  });

  test("the co-creator: a split of 0 to 10,000 bps, signing, never the creator, a team key or the admin", async () => {
    const w = await usdcWorld();
    const [co, team] = [await fundedWallet(w, 1n), w.team];
    expectError((await openUsdc(w, w.creator, { signer: co, shareBps: 10_001 })).sent, "CoCreatorSplitOutOfRange");
    expectError((await openUsdc(w, w.creator, { signer: co, shareBps: 65_535 })).sent, "CoCreatorSplitOutOfRange");
    // Sprint 29b [FD 2026-10-29]: the co-creator may take none of the share or all of it.
    for (const shareBps of [0, 10_000]) expectOk((await openUsdc(w, w.creator, { signer: co, shareBps })).sent);
    expectError((await openUsdc(w, w.creator, { signer: team, shareBps: 3_000 })).sent, "CoCreatorNotAllowed");
    expectError((await openUsdc(w, w.creator, { signer: w.admin, shareBps: 3_000 })).sent, "CoCreatorNotAllowed");
    const args = usdcArgs(w);
    const coCreator = { signer: co, shareBps: 3_000 };
    const ix = await buildOpenCampaign({ creator: w.creator, args, usdc: w.usdc, coCreator });
    const accounts = ix.accounts!.map((a, i) => (i === 10 ? { address: a.address, role: AccountRole.READONLY } : a));
    const unsigned: Instruction = { ...ix, accounts };
    expectError(await send(w, [unsigned]), "CoCreatorNotSigner");
    expectOk(await send(w, [ix]));
    expect(readCampaign(w, await P.campaignPda(args.id))).toMatchObject({ co_creator: co.address });
    expectOk(await joinUsdc(w, w.baker, await P.campaignPda(args.id), P.Side.Yes, USD));
  });
});
