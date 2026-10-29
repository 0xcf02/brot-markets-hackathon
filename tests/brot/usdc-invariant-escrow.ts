/**
 * Purpose: the escrow's part of the randomized USDC invariants (Sprint 29b, Gate 1; V5-PROGRAM-SPEC 1.0.6 sections
 *          5.13 and 8): a recipient's ATA made unusable at random (closed: the reserve; frozen or given away: the
 *          escrow), the payout sent with or without the escrow slots as the ATA needs, each escrow tracked, and every
 *          escrow released once its ATA is restored, exactly what it holds, once; plus a USDC voucher reclaimed to a
 *          loader whose ATA may be frozen or given away.
 * Version: 0.0.1
 * Sprint:  29b (USDC: the escrow, the co-creator's full split and a changeable mint)
 */
import { expect } from "bun:test";
import type { Address, Instruction } from "@solana/kit";

import { buildVoucherLoad, buildVoucherReclaim } from "@brot/sdk/tx";

import { escrowPda, giveAway } from "./escrow-kit";
import type { Rng } from "./invariant-harness";
import * as P from "./program";
import { expectError, expectOk, now, send, setTime, type Sent } from "./setup";
import { ataOf, closeTokenAccount, setTokenAccount, setTokenState, tokenBalance } from "./usdc-kit";
import * as U from "./usdc-support";

/** What the randomized run keeps: its world, its stream, the token accounts it counts and the escrows to release. */
export type Run = {
  w: U.UsdcWorld;
  rng: Rng;
  tracked: Set<Address>;
  total: bigint;
  reached: Set<string>;
  pending: { source: Address; recipient: Address; restore: () => void }[];
};

/** How a recipient's ATA is made unusable: closed (the reserve), frozen or given away (the escrow). */
export type Spoil = "closed" | "frozen" | "given";

/** Spoils `owner`'s ATA one time in `one_in` (or never), returning how and the function that restores it. */
export async function maybeSpoil(
  r: Run,
  owner: Address,
  oneIn: number,
): Promise<{ spoil: Spoil | undefined; restore: () => void }> {
  const ata = await ataOf(owner, r.w.mint);
  if (r.rng.next() >= 1 / oneIn) return { spoil: undefined, restore: () => {} };
  const spoil = r.rng.pick(["closed", "frozen", "given"] as const) as Spoil;
  const held = tokenBalance(r.w, ata);
  if (spoil === "closed") closeTokenAccount(r.w, ata);
  if (spoil === "frozen") setTokenState(r.w, ata, 2);
  if (spoil === "given") giveAway(r.w, ata, P.SYSTEM_PROGRAM_ID);
  const restore = () => {
    if (spoil === "closed") setTokenAccount(r.w.client, ata, r.w.mint, owner, held);
    if (spoil === "frozen") setTokenState(r.w, ata, 1);
    if (spoil === "given") giveAway(r.w, ata, owner);
  };
  return { spoil, restore };
}

/**
 * A payout to a spoiled ATA: closed, the reserve (`PayoutReserved`, nothing moved), then paid once restored; frozen or
 * given away, refused without the escrow slots (`EscrowRequired`), then paid into the escrow, tracked and kept for
 * release. `build(escrow)` is the payout with or without its escrow slots; `reserves`, whether a held call moves nothing.
 */
export async function payThrough(
  r: Run,
  { source, recipient }: { source: Address; recipient: Address },
  spoiled: Awaited<ReturnType<typeof maybeSpoil>>,
  build: (escrow: boolean) => Promise<Instruction>,
  reserves = true,
): Promise<Sent> {
  if (spoiled.spoil === "closed") {
    // Held back: `PayoutReserved` when nothing else moves (a creator share pays its other part instead).
    const held = expectOk(await send(r.w, [await build(false)]));
    expect(held.events.some((e) => e.name === "PayoutReserved")).toBe(reserves);
    spoiled.restore();
    r.reached.add("reserve-closed");
    return expectOk(await send(r.w, [await build(false)]));
  }
  if (spoiled.spoil) {
    expectError(await send(r.w, [await build(false)]), "EscrowRequired");
    const paid = expectOk(await send(r.w, [await build(true)]));
    r.tracked.add(await escrowPda(source, recipient, r.w.mint));
    r.pending.push({ source, recipient, restore: spoiled.restore });
    r.reached.add(`escrow-${spoiled.spoil}`);
    return paid;
  }
  return expectOk(await send(r.w, [await build(false)]));
}

/** Releases every pending escrow: refused while its ATA cannot take it, then all it holds, once; the escrow closed. */
export async function releaseAll(r: Run) {
  for (const p of r.pending.splice(0)) {
    const escrow = await escrowPda(p.source, p.recipient, r.w.mint);
    const held = tokenBalance(r.w, escrow);
    expectError(await send(r.w, [await U.releaseIx(r.w, p.source, p.recipient)]), "RecipientTokenUnusable");
    p.restore();
    const ata = await ataOf(p.recipient, r.w.mint);
    const before = tokenBalance(r.w, ata);
    expectOk(await send(r.w, [await U.releaseIx(r.w, p.source, p.recipient)]));
    expect([tokenBalance(r.w, ata) - before, r.w.client.svm.getAccount(escrow).exists]).toEqual([held, false]);
    expectError(await send(r.w, [await U.releaseIx(r.w, p.source, p.recipient)]), "TokenAccountMismatch");
  }
}

/** A USDC voucher loaded for `baker`, expired and reclaimed to its loader, whose ATA may be spoiled; the voucher closed. */
export async function voucherRound(r: Run, baker: Address, nonce: bigint) {
  const { w } = r;
  const loader = w.voucherAuthority;
  const units = r.rng.big(U.USD, 50n * U.USD);
  await U.fundUsdc(w, loader.address, tokenBalance(w, await ataOf(loader.address, w.mint)) + units);
  r.total += units;
  const load = { loader, baker, lamports: units, nonce, usdc: w.usdc };
  expectOk(await send(w, [await buildVoucherLoad(load)]));
  setTime(w.client, now(w.client) + 2n * 86_400n);
  const voucher = await P.voucherPda(baker, nonce);
  const spoiled = await maybeSpoil(r, loader.address, 2);
  if (spoiled.spoil === "closed") {
    const ix = await buildVoucherReclaim({ voucher, loader: loader.address, usdc: { ...w.usdc, toFeeVault: false } });
    expectError(await send(w, [ix]), "RecipientTokenUnusable");
    spoiled.restore();
    spoiled.spoil = undefined;
  }
  const build = async (escrow: boolean) =>
    buildVoucherReclaim({ voucher, loader: loader.address, usdc: { ...w.usdc, toFeeVault: false, escrow } });
  await payThrough(r, { source: voucher, recipient: loader.address }, spoiled, build);
  expect(w.client.svm.getAccount(voucher).exists).toBe(false);
  r.reached.add(spoiled.spoil ? "voucher-escrow" : "voucher");
}
