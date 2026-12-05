/**
 * Purpose: what the tests of rule 3 share (Sprint 57, `checks::role_keys_cannot_join`): the six key classes of a world (the admin, a
 *          pending admin, a team key, the credits authority, the house opener, the voucher authority), each funded in SOL and USDC and
 *          holding a SOL voucher (nonce 0) and a USDC voucher (nonce 1) loaded by another key, so every join path can be tried with every
 *          class; and the world on the devnet binary or on the mainnet one (`target/mainnet/brot_markets.so`, when built).
 * Version: 0.1.0
 * Sprint:  57 (lane qp)
 */
import { existsSync, readFileSync } from "node:fs";
import { lamports, type Address, type KeyPairSigner } from "@solana/kit";

import { buildVoucherLoad } from "@brot/sdk/tx";

import type { BrotErrorName } from "./errors";
import * as I from "./instructions";
import * as P from "./program";
import { expectOk, fundedWallet, send } from "./setup";
import { withProgram } from "./setup-program";
import { fundUsdc, USD, type UsdcWorld } from "./usdc-support";

export const MAINNET_SO = "target/mainnet/brot_markets.so";
export type Cluster = "devnet" | "mainnet";
/** The binaries a run can use: the devnet build always, the mainnet one when `cargo build-sbf --features mainnet` wrote it. */
export const CLUSTERS: [Cluster, boolean][] = [
  ["devnet", true],
  ["mainnet", existsSync(MAINNET_SO)],
];

/** `make` in a world running `cluster`'s binary. */
export async function inWorld<T>(cluster: Cluster, make: () => Promise<T>): Promise<T> {
  if (cluster === "devnet") return make();
  return withProgram(new Uint8Array(readFileSync(MAINNET_SO)), new Set(), make);
}

export type KeyClass = { name: string; key: KeyPairSigner; error: BrotErrorName };

/** The six classes, each holding 1,000 SOL and US$10,000 in USDC; the pending admin is named by `admin_transfer_admin`. */
export async function keyClasses(w: UsdcWorld): Promise<KeyClass[]> {
  const pending = await fundedWallet(w, 100n);
  expectOk(await send(w, [await I.transferAdminIx(w.admin, pending.address)]));
  const classes: KeyClass[] = [
    { name: "admin", key: w.admin, error: "AdminCannotJoin" },
    { name: "pending admin", key: pending, error: "PendingAdminCannotJoin" },
    { name: "team key", key: w.team, error: "TeamKeyCannotJoin" },
    { name: "credits authority", key: w.authority, error: "CreditsAuthorityCannotJoin" },
    { name: "house opener", key: w.opener, error: "HouseOpenerCannotJoin" },
    { name: "voucher authority", key: w.voucherAuthority, error: "VoucherAuthorityCannotJoin" },
  ];
  for (const { key } of classes) {
    w.client.svm.airdrop(key.address, lamports(1_000n * P.SOL));
    await fundUsdc(w, key.address, 10_000n * USD);
  }
  return classes;
}

/** Who loads a voucher for `key`: the voucher authority, or the admin when `key` is the voucher authority itself. */
export const loaderFor = (w: UsdcWorld, key: Address): KeyPairSigner =>
  key === w.voucherAuthority.address ? w.admin : w.voucherAuthority;

/** A SOL voucher (nonce 0) and a USDC voucher (nonce 1) for `baker`, loaded by `loaderFor`: 5 SOL and US$5 unless `amounts` says. */
export async function giveVouchers(w: UsdcWorld, baker: Address, amounts = { sol: 5n * P.SOL, usd: 5n * USD }) {
  const loader = loaderFor(w, baker);
  expectOk(await send(w, [await buildVoucherLoad({ loader, baker, lamports: amounts.sol, nonce: 0n })]));
  expectOk(await send(w, [await buildVoucherLoad({ loader, baker, lamports: amounts.usd, nonce: 1n, usdc: w.usdc })]));
}
