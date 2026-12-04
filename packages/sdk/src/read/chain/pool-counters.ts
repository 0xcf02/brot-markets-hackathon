/**
 * Purpose: the two pool accounts kinds 11 and 13 read, parsed the way the program parses them, owner first: a Meteora DAMM v2
 *          pool's protocol-fee counters and fee mode (kind 11, `DammV2FeesAtLeast`) and a CLMM-shaped pool's fee totals
 *          (kind 13, `ClmmFeesAtLeast`), each on the pool's wrapped-SOL side. Mirrors
 *          programs/brot-markets/src/readers/values/{damm_v2_fees,clmm_fees,mod}.rs.
 * Version: 0.3.0 (Sprint 54's fix round: kind 13's `open_time` after the deadline, Raydium's program only; 0.2.0, kind 11's live-pool rows, kind 13's three owners and its swap bit, kind 12's locked LP; 0.1.0)
 * Sprint:  54 (lane qw; the readers were built in Sprint 53 and changed in Sprint 54 by lane qp-b)
 *
 * Each refuses with the reader's own errors, in the program's order: `ReaderWrongOwner` before a byte is read, then
 * `ReaderBadLayout` (the size, then the discriminator), then `PoolHasNoSolSide` when neither mint is wrapped SOL. Kind 13
 * accepts three programs (Raydium CLMM's DEVNET program, PancakeSwap's and Stabble's, each on its captured bytes); Raydium's
 * mainnet id is refused. Kind 12 reads Meteora's older AMM `Pool` (the Pool discriminator it shares with DAMM v2, so the owner decides).
 * A counter above `i128::MAX` saturates there (a u64 never does).
 */
import { address, getAddressDecoder, type Address } from "@solana/kit";

import { refuse } from "../errors";
import { bytesEqual } from "../bytes";
import { DAMM_V2_PROGRAM_ID, WSOL_MINT } from "../constants";
import { Cursor } from "./cursor";

/** The three CLMM-shaped programs kind 13 reads (`constants/questions.rs`): Raydium's devnet id, PancakeSwap's and Stabble's. */
export const RAYDIUM_CLMM_DEVNET_PROGRAM_ID = address("devi51mZmdwUJGU9hjN27vEz64Gps7uUefqxg27EAtH");
export const PANCAKE_CLMM_PROGRAM_ID = address("HpNfyc2Saw7RKkQd8nEL4khUcuPhQ7WwY1B2qjx8jxFq");
export const STABBLE_CLMM_PROGRAM_ID = address("6dMXqGZ3ga2dikrYS9ovDXgHGh5RUsb2RTUj6hrQXhk6");
export const CLMM_OWNERS: readonly string[] = [
  RAYDIUM_CLMM_DEVNET_PROGRAM_ID,
  PANCAKE_CLMM_PROGRAM_ID,
  STABBLE_CLMM_PROGRAM_ID,
];
/** Meteora's older constant-product AMM (kind 12's pool owner, `AMM_V1_PROGRAM_ID`). */
export const AMM_V1_PROGRAM_ID = address("Eo7WjKq67rjJQSZxS6z3YkapzY3eMj6Xy8X5EQVn5UaB");

/** DAMM v2's `Pool`: 1,112 bytes starting with `sha256("account:Pool")[..8]`. */
export const DAMM_DISCRIMINATOR = [0xf1, 0x9a, 0x6d, 0x04, 0x11, 0xb1, 0x6d, 0xbc] as const;
export const DAMM_LEN = 1_112;
/** The offsets `values/damm_v2_fees.rs` pins: the mints, `total_protocol_{a,b}_fee` and `collect_fee_mode`. */
export const DAMM_FEES_AT = { mintA: 168, mintB: 200, protocolA: 600, protocolB: 608, collectFeeMode: 484 } as const;
/** The one `collect_fee_mode` proven to book a fee in token A. */
export const BOTH_TOKENS = 0;
/** The last mode the program defines (`CollectFeeMode`: BothToken, OnlyB, Compounding): a wrapped-SOL-as-B pool under a mode past it is `ReaderBadLayout`. */
export const LAST_MODE = 2;
/** `damm_v2_live.rs`: `protocol_fee_percent` (u8), `activation_point` (u64), `activation_type` (u8: 1 a Unix second) and `pool_status` (u8: 0 enabled). */
export const DAMM_LIVE_AT = {
  protocolFeePercent: 48,
  activationPoint: 472,
  activationType: 480,
  poolStatus: 481,
} as const;
export const BY_TIMESTAMP = 1;

/** A CLMM `PoolState`: 1,544 bytes starting with `sha256("account:PoolState")[..8]`. */
export const CLMM_DISCRIMINATOR = [0xf7, 0xed, 0xe3, 0xf5, 0xd7, 0xc3, 0xde, 0x46] as const;
export const CLMM_LEN = 1_544;
/** The offsets `values/clmm_fees.rs` pins: the two mints and `total_fees_token_{0,1}`. */
export const CLMM_FEES_AT = {
  mint0: 73,
  mint1: 105,
  fees0: 1_032,
  fees1: 1_048,
  status: 389,
  openTime: 1_080,
} as const;
/** `PoolState.status`: bit 4 set disables the swap, so no fee is ever charged (`SWAP_DISABLED`). */
export const SWAP_DISABLED = 1 << 4;

/** Meteora's older AMM `Pool`: 952 bytes, the same `Pool` discriminator as DAMM v2's; `total_locked_lp` (u64) at 395. */
const AMM_LEN = 952;
export const AMM_LOCKED_LP_AT = 395;

const decodeAddress = (bytes: Uint8Array): Address => getAddressDecoder().decode(bytes);

/** A cursor at `offset` of `data`, which the whole-account check has already sized. */
function at(data: Uint8Array, offset: number): Cursor {
  const cursor = new Cursor(data);
  cursor.skip(offset);
  return cursor;
}

/** Which of a pool's two tokens is wrapped SOL (`sol_side`): the first when both are; `PoolHasNoSolSide` when neither. */
export function solSide(first: string, second: string): "first" | "second" {
  if (first === WSOL_MINT) return "first";
  if (second === WSOL_MINT) return "second";
  return refuse("PoolHasNoSolSide");
}

/** A DAMM v2 pool's fee counters as `read_fees` takes them. */
export type DammFees = {
  mintA: Address;
  mintB: Address;
  protocolA: bigint;
  protocolB: bigint;
  collectFeeMode: number;
};

/** `read_fees`: the owner, exactly 1,112 bytes, the discriminator, then the five fields. */
export function readDammFees(owner: string, data: Uint8Array): DammFees {
  if (owner !== DAMM_V2_PROGRAM_ID) refuse("ReaderWrongOwner");
  if (data.length !== DAMM_LEN) refuse("ReaderBadLayout");
  if (!bytesEqual(data.subarray(0, 8), DAMM_DISCRIMINATOR)) refuse("ReaderBadLayout");
  return {
    mintA: decodeAddress(at(data, DAMM_FEES_AT.mintA).take(32)),
    mintB: decodeAddress(at(data, DAMM_FEES_AT.mintB).take(32)),
    protocolA: at(data, DAMM_FEES_AT.protocolA).u64(),
    protocolB: at(data, DAMM_FEES_AT.protocolB).u64(),
    collectFeeMode: at(data, DAMM_FEES_AT.collectFeeMode).u8(),
  };
}

/** Kind 11's value: the protocol fees booked on the pool's wrapped-SOL side (`sol_protocol_fees`). */
export function dammSolProtocolFees(owner: string, data: Uint8Array): bigint {
  const fees = readDammFees(owner, data);
  return solSide(fees.mintA, fees.mintB) === "first" ? fees.protocolA : fees.protocolB;
}

/**
 * Kind 11's value at an opening (`sol_protocol_fees_at_birth`): the same, for a live pool whose SOL counter can move by the deadline.
 * In the program's order, after `PoolHasNoSolSide`: wrapped SOL as token B needs a mode the program defines (0 to 2, else
 * `ReaderBadLayout`), as token A mode 0 only (else `AnswerImpossibleAtBirth`: no fee is booked there); then the pool is enabled, takes a
 * protocol share and has activated by the deadline when it activates by time (`AnswerImpossibleAtBirth` for each; a pool that
 * activates by slot is not compared: a slot is not a time).
 */
export function dammSolProtocolFeesAtBirth(owner: string, data: Uint8Array, deadlineAt: bigint): bigint {
  const fees = readDammFees(owner, data);
  const side = solSide(fees.mintA, fees.mintB);
  if (side === "second" && fees.collectFeeMode > LAST_MODE) refuse("ReaderBadLayout");
  if (side === "first" && fees.collectFeeMode !== BOTH_TOKENS) refuse("AnswerImpossibleAtBirth");
  if (at(data, DAMM_LIVE_AT.poolStatus).u8() !== 0) refuse("AnswerImpossibleAtBirth");
  if (at(data, DAMM_LIVE_AT.protocolFeePercent).u8() === 0) refuse("AnswerImpossibleAtBirth");
  const byTime = at(data, DAMM_LIVE_AT.activationType).u8() === BY_TIMESTAMP;
  if (byTime && at(data, DAMM_LIVE_AT.activationPoint).u64() > deadlineAt) refuse("AnswerImpossibleAtBirth");
  return side === "first" ? fees.protocolA : fees.protocolB;
}

/** The pool's fee totals on the wrapped-SOL side, its status byte read after (`read_totals`, then `sol_total`). */
function clmmSide(owner: string, data: Uint8Array): { fees: bigint; status: number } {
  if (!CLMM_OWNERS.includes(owner)) refuse("ReaderWrongOwner");
  if (data.length !== CLMM_LEN) refuse("ReaderBadLayout");
  if (!bytesEqual(data.subarray(0, 8), CLMM_DISCRIMINATOR)) refuse("ReaderBadLayout");
  const side = solSide(
    decodeAddress(at(data, CLMM_FEES_AT.mint0).take(32)),
    decodeAddress(at(data, CLMM_FEES_AT.mint1).take(32)),
  );
  return {
    fees: at(data, side === "first" ? CLMM_FEES_AT.fees0 : CLMM_FEES_AT.fees1).u64(),
    status: at(data, CLMM_FEES_AT.status).u8(),
  };
}

/** Kind 13's value: `total_fees_token_{0,1}` on the pool's wrapped-SOL side (`sol_fees`), on any of the three programs. */
export const clmmSolFees = (owner: string, data: Uint8Array): bigint => clmmSide(owner, data).fees;

/**
 * Kind 13's value at an opening (`sol_fees_at_birth`): the same, for a pool whose swap is enabled and, on Raydium's program ONLY, whose
 * `open_time` (a u64 Unix second at 1,080) is not after the deadline (`AnswerImpossibleAtBirth` otherwise: no fee is charged without a swap,
 * nor before the pool opens; equal is not late). PancakeSwap's and Stabble's `open_time` is NOT read: every capture of theirs holds zero there,
 * so no byte shows the offset under their programs. The order is the program's: owner, size, discriminator, the SOL side, the swap bit, the time.
 */
export function clmmSolFeesAtBirth(owner: string, data: Uint8Array, deadlineAt: bigint): bigint {
  const pool = clmmSide(owner, data);
  if ((pool.status & SWAP_DISABLED) !== 0) refuse("AnswerImpossibleAtBirth");
  // A time past an i64 is past any deadline (`i64::try_from(open_time).map_or(true, |at| at > deadline_at)`).
  if (owner === RAYDIUM_CLMM_DEVNET_PROGRAM_ID && at(data, CLMM_FEES_AT.openTime).u64() > deadlineAt)
    refuse("AnswerImpossibleAtBirth");
  return pool.fees;
}

/** Kind 12's value (`read_locked_lp`): the older AMM pool's `total_locked_lp`, in LP units: owner, exactly 952 bytes, the `Pool` discriminator. */
export function ammLockedLp(owner: string, data: Uint8Array): bigint {
  if (owner !== AMM_V1_PROGRAM_ID) refuse("ReaderWrongOwner");
  if (data.length !== AMM_LEN) refuse("ReaderBadLayout");
  if (!bytesEqual(data.subarray(0, 8), DAMM_DISCRIMINATOR)) refuse("ReaderBadLayout");
  return at(data, AMM_LOCKED_LP_AT).u64();
}
