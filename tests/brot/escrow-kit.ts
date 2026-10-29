/**
 * Purpose: the test kit's escrow (Sprint 29b, V5-PROGRAM-SPEC 1.0.6 section 5.13): a payout's escrow
 *          `["escrow", source, recipient]` derived here apart from the SDK, `escrow_release` built by hand from the
 *          program's slot order, an escrow written straight into LiteSVM (a token account that owns itself), a token
 *          account given away to another owner, and the fee vault's lamports read back.
 * Version: 0.0.1
 * Sprint:  29b (USDC: the escrow, the co-creator's full split and a changeable mint)
 */
import { getAddressEncoder, getProgramDerivedAddress, type Address } from "@solana/kit";

import { data, eventSlots, ix, ro, rw } from "./instructions";
import * as P from "./program";
import type { Client } from "./setup";
import { ataOf, setTokenAccount, SPL_TOKEN } from "./usdc-kit";

/** `escrow_release`'s discriminator. */
export const ESCROW_RELEASE = 50;

const key = (a: Address) => getAddressEncoder().encode(a);

/** `["escrow", source, recipient, mint]`, the source a campaign or a voucher (the mint since the review round). */
export const escrowPda = async (source: Address, recipient: Address, mint: Address) =>
  (
    await getProgramDerivedAddress({
      programAddress: P.PROGRAM_ID,
      seeds: ["escrow", key(source), key(recipient), key(mint)],
    })
  )[0];

/** `escrow_release` in the program's slot order: the recipient's ATA unless `over` names other slots. */
export async function escrowReleaseIx(
  source: Address,
  recipient: Address,
  mint: Address,
  over: { escrow?: Address; token?: Address; feeVault?: Address; tokenProgram?: Address } = {},
) {
  const escrow = over.escrow ?? (await escrowPda(source, recipient, mint));
  const accounts = [rw(escrow), ro(source), ro(recipient), rw(over.token ?? (await ataOf(recipient, mint)))];
  accounts.push(ro(mint), rw(over.feeVault ?? (await P.feeVaultPda())), ro(over.tokenProgram ?? SPL_TOKEN));
  return ix([...accounts, ...eventSlots()], data(ESCROW_RELEASE));
}

/** Writes `recipient`'s escrow of `source` holding `units` of `mint`, as a payout into it would leave it. */
export async function writeEscrow(client: Client, source: Address, recipient: Address, mint: Address, units: bigint) {
  const escrow = await escrowPda(source, recipient, mint);
  setTokenAccount(client, escrow, mint, escrow, units);
  return escrow;
}

/** Gives the token account at `at` away to `owner` in place, as the SPL Token program's `SetAuthority` would. */
export function giveAway(w: { client: Client }, at: Address, owner: Address) {
  const account = w.client.svm.getAccount(at);
  if (!account || !account.exists) throw new Error(`no token account at ${at}`);
  const bytes = new Uint8Array(account.data);
  bytes.set(key(owner), 32);
  w.client.svm.setAccount({ ...account, address: at, data: bytes });
}

/** An account's lamports, 0 when it does not exist. */
export function lamportsOf(w: { client: Client }, at: Address): bigint {
  const account = w.client.svm.getAccount(at);
  return account && account.exists ? BigInt(account.lamports) : 0n;
}
