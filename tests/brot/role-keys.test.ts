/**
 * Purpose: rule 3 on the binary (Sprint 57 [FD 2026-11-25; the keys FD 2026-12-05, "Papéis, seeder incluso"]): the admin, the pending admin,
 *          a team key, the credits authority, the house opener and the voucher authority are each refused, with their own error and nothing
 *          moved, on the four joins (`user_join_campaign`, `sponsor_join_campaign`, `seeder_join_campaign`, `user_join_with_voucher`) in SOL
 *          and in USDC, on the devnet binary and, when `target/mainnet/brot_markets.so` is built, on the mainnet one; a plain wallet passes
 *          every path (the control); a world with no role named and no pending admin refuses nobody; and `admin_accept_admin` clears the
 *          pending admin, whose old key is then refused as the admin it became while the former admin joins freely. The pots' joins and the
 *          Fornada's ticket are in role-keys-pots.test.ts and role-keys-fornada.test.ts. Runs after the SBF build.
 * Version: 0.1.0
 * Sprint:  57 (lane qp)
 */
import { describe, expect, test } from "bun:test";
import type { Address, KeyPairSigner } from "@solana/kit";

import {
  buildJoinWithVoucher,
  buildSeederJoinCampaign,
  buildSponsorJoinCampaign,
  buildVoucherLoad,
} from "@brot/sdk/tx";

import { join, readCampaign } from "./flows";
import { joinWorld } from "./join-campaign-support";
import * as I from "./instructions";
import * as P from "./program";
import { CLUSTERS, giveVouchers, inWorld, keyClasses, loaderFor } from "./role-keys-kit";
import { balance, expectError, expectOk, fundedWallet, send, type Sent } from "./setup";
import { sealedEntry } from "./sealed-support";
import { fundUsdc, joinUsdc, openUsdc, USD, usdcOf, usdcWorld, vaultUnits, type UsdcWorld } from "./usdc-support";
import { opened, seed, spend } from "./vouchers";

type Path = [label: string, run: (who: KeyPairSigner) => Promise<Sent>];

/** Every join path of a world with a SOL campaign and a USDC one, each as what a signer sends. */
function paths(w: UsdcWorld, sol: Address, usdc: Address): Path[] {
  const metric = (campaign: Address) => readCampaign(w, campaign).metric_account as Address;
  const sealedUsdc = async (sponsor: KeyPairSigner) =>
    send(w, [
      await buildSponsorJoinCampaign({
        ...{ sponsor, campaign: usdc, metricAccount: metric(usdc), side: P.Side.No, entryUsd: 500n },
        ...{ maxLamports: 500n * USD, minReturnBps: 0, expectedEntryTotal: 0n, expectedParamsVersion: 0 },
        ...{ joinIndex: 0, usdc: w.usdc },
      }),
    ]);
  const seederUsdc = async (seeder: KeyPairSigner) =>
    send(w, [
      await buildSeederJoinCampaign({
        ...{ seeder, campaign: usdc, metricAccount: metric(usdc), side: P.Side.Yes, usd: 500n },
        ...{ maxLamports: 500n * USD, minReturnBps: 0, expectedEntryTotal: 0n, expectedParamsVersion: 0 },
        ...{ joinIndex: 0, usdc: w.usdc },
      }),
    ]);
  const voucher = (campaign: Address, nonce: bigint, units: boolean) => async (baker: KeyPairSigner) =>
    send(w, [
      await buildJoinWithVoucher({
        ...{ baker, campaign, metricAccount: metric(campaign), nonce, loader: loaderFor(w, baker.address).address },
        ...{ side: P.Side.Yes, minReturnBps: 0, expectedEntryTotal: 0n, joinIndex: 0 },
        ...(units ? { usdc: w.usdc } : {}),
      }),
    ]);
  return [
    ["user_join_campaign, SOL", (k) => join(w, k, sol, { side: P.Side.Yes, amount: P.SOL })],
    ["user_join_campaign, USDC", (k) => joinUsdc(w, k, usdc, P.Side.Yes, 10n * USD)],
    ["sponsor_join_campaign, SOL", (k) => sealedEntry(w, k, sol, { side: P.Side.No })],
    ["sponsor_join_campaign, USDC", sealedUsdc],
    ["seeder_join_campaign, SOL", (k) => seed(w, k, sol, 500n)],
    ["seeder_join_campaign, USDC", seederUsdc],
    ["user_join_with_voucher, SOL", voucher(sol, 0n, false)],
    ["user_join_with_voucher, USDC", voucher(usdc, 1n, true)],
  ];
}

for (const [cluster, built] of CLUSTERS) {
  describe.skipIf(!built)(`rule 3 on the ${cluster} binary`, () => {
    test(`on the ${cluster} binary every key class is refused on every join path, with its own error and nothing moved; a plain wallet passes`, async () => {
      const w = await inWorld(cluster, usdcWorld);
      const classes = await keyClasses(w);
      for (const { key } of classes) await giveVouchers(w, key.address);
      const sol = (await opened(w)).campaign;
      const usdc = (await openUsdc(w)).campaign;
      const vaults = [await P.vaultPda(sol), await P.vaultPda(usdc)];
      const everyPath = paths(w, sol, usdc);
      for (const { name, key, error } of classes) {
        for (const [label, run] of everyPath) {
          const before = [balance(w, key.address), await usdcOf(w, key.address), ...vaults.map((v) => balance(w, v))];
          const units = await vaultUnits(w, usdc);
          const sent = await run(key);
          try {
            expectError(sent, error);
          } catch (cause) {
            throw new Error(`${name} on ${label}: ${(cause as Error).message}`);
          }
          const after = [balance(w, key.address), await usdcOf(w, key.address), ...vaults.map((v) => balance(w, v))];
          expect(after, `${name} on ${label} moved lamports or units`).toEqual(before);
          expect(await vaultUnits(w, usdc)).toBe(units);
        }
      }
      // The control: a plain wallet, funded and holding both vouchers (a fresh one per path: an entry's total is signed), passes every path.
      for (const [label, run] of everyPath) {
        const plain = await fundedWallet(w, 1_000n);
        await fundUsdc(w, plain.address, 10_000n * USD);
        await giveVouchers(w, plain.address);
        const sent = await run(plain);
        expect(sent.ok, `a plain wallet on ${label}: ${sent.ok ? "" : sent.error}`).toBe(true);
      }
    }, 600_000);
  });
}

describe("rule 3: the config's own states", () => {
  test("a world with no role named and no pending admin: a plain wallet joins on the four paths", async () => {
    const { w, admin, campaign } = await joinWorld();
    const plain = await fundedWallet(w, 1_000n);
    expectOk(await join(w, plain, campaign, { side: P.Side.Yes, amount: P.SOL }));
    expectOk(await seed(w, plain, campaign, 500n));
    expectOk(await sealedEntry(w, plain, campaign, { side: P.Side.No }));
    // The admin names a voucher for the plain wallet (no voucher authority is set: the admin loads), and the wallet spends it.
    expectOk(
      await send(w, [await buildVoucherLoad({ loader: admin, baker: plain.address, lamports: 5n * P.SOL, nonce: 0n })]),
    );
    expectOk(await spend(w, plain, campaign));
  }, 120_000);

  test("a pending admin is refused while named, and joins once the transfer is cancelled with the zero address", async () => {
    const w = await inWorld("devnet", usdcWorld);
    const campaign = (await opened(w)).campaign;
    const pending = await fundedWallet(w, 1_000n);
    expectOk(await send(w, [await I.transferAdminIx(w.admin, pending.address)]));
    expectError(await join(w, pending, campaign, { side: P.Side.Yes, amount: P.SOL }), "PendingAdminCannotJoin");
    expectOk(await send(w, [await I.transferAdminIx(w.admin, P.SYSTEM_PROGRAM_ID)]));
    expectOk(await join(w, pending, campaign, { side: P.Side.Yes, amount: P.SOL }));
  }, 120_000);

  test("admin_accept_admin clears the pending admin: its key is refused as the admin it became, the former admin joins", async () => {
    const w = await inWorld("devnet", usdcWorld);
    const campaign = (await opened(w)).campaign;
    const next = await fundedWallet(w, 1_000n);
    expectOk(await send(w, [await I.transferAdminIx(w.admin, next.address)]));
    expectError(await join(w, next, campaign, { side: P.Side.Yes, amount: P.SOL }), "PendingAdminCannotJoin");
    expectOk(await send(w, [await I.acceptAdminIx(next)]));
    expectError(await join(w, next, campaign, { side: P.Side.Yes, amount: P.SOL }), "AdminCannotJoin");
    // The former admin holds no role in the config any more.
    expectOk(await join(w, w.admin, campaign, { side: P.Side.Yes, amount: P.SOL }));
  }, 120_000);
});
