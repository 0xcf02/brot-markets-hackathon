/**
 * Purpose: the two pool accounts kinds 11 and 13 read, parsed the way the program parses them, owner first: a Meteora DAMM v2
 *          pool's protocol-fee counters and fee mode (kind 11, `DammV2FeesAtLeast`) and a CLMM-shaped pool's fee totals
 *          (kind 13, `ClmmFeesAtLeast`), each on the pool's wrapped-SOL side. Mirrors
 *          programs/brot-markets/src/readers/values/{damm_v2_fees,clmm_fees,mod}.rs.
 * Version: 0.1.0
 * Sprint:  54 (lane qw; the readers were built in Sprint 53)
 *
 * Each refuses with the reader's own errors, in the program's order: `ReaderWrongOwner` before a byte is read, then
 * `ReaderBadLayout` (the size, then the discriminator), then `PoolHasNoSolSide` when neither mint is wrapped SOL. Kind 13
 * accepts Raydium CLMM's DEVNET program only: PancakeSwap's and Stabble's `PoolState` are not captured, and Raydium's mainnet
 * id is refused. A counter above `i128::MAX` saturates there (a u64 never does).
 */
import { address, getAddressDecoder, type Address } from "@solana/kit";

import { refuse } from "../errors";
import { bytesEqual } from "../bytes";
import { DAMM_V2_PROGRAM_ID, WSOL_MINT } from "../constants";
import { Cursor } from "./cursor";

/** Raydium CLMM's devnet program: the one owner kind 13 reads (`RAYDIUM_CLMM_DEVNET_PROGRAM_ID`). */
export const RAYDIUM_CLMM_DEVNET_PROGRAM_ID = address("devi51mZmdwUJGU9hjN27vEz64Gps7uUefqxg27EAtH");

/** DAMM v2's `Pool`: 1,112 bytes starting with `sha256("account:Pool")[..8]`. */
const DAMM_DISCRIMINATOR = [0xf1, 0x9a, 0x6d, 0x04, 0x11, 0xb1, 0x6d, 0xbc] as const;
const DAMM_LEN = 1_112;
/** The offsets `values/damm_v2_fees.rs` pins: the mints, `total_protocol_{a,b}_fee` and `collect_fee_mode`. */
export const DAMM_FEES_AT = { mintA: 168, mintB: 200, protocolA: 600, protocolB: 608, collectFeeMode: 484 } as const;
/** The one `collect_fee_mode` proven to book a fee in token A. */
const BOTH_TOKENS = 0;

/** A CLMM `PoolState`: 1,544 bytes starting with `sha256("account:PoolState")[..8]`. */
const CLMM_DISCRIMINATOR = [0xf7, 0xed, 0xe3, 0xf5, 0xd7, 0xc3, 0xde, 0x46] as const;
const CLMM_LEN = 1_544;
/** The offsets `values/clmm_fees.rs` pins: the two mints and `total_fees_token_{0,1}`. */
export const CLMM_FEES_AT = { mint0: 73, mint1: 105, fees0: 1_032, fees1: 1_048 } as const;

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
 * Kind 11's value at an opening (`sol_protocol_fees_at_birth`): the same, for a pool whose SOL counter can move. A pool whose
 * wrapped SOL is token A under a `collect_fee_mode` other than 0 books no fee there, so its answer is NO from the start
 * (`AnswerImpossibleAtBirth`), and the check comes after `PoolHasNoSolSide`.
 */
export function dammSolProtocolFeesAtBirth(owner: string, data: Uint8Array): bigint {
  const fees = readDammFees(owner, data);
  const side = solSide(fees.mintA, fees.mintB);
  if (side === "first" && fees.collectFeeMode !== BOTH_TOKENS) refuse("AnswerImpossibleAtBirth");
  return side === "first" ? fees.protocolA : fees.protocolB;
}

/** Kind 13's value: `total_fees_token_{0,1}` on the pool's wrapped-SOL side (`sol_fees`), Raydium's devnet program only. */
export function clmmSolFees(owner: string, data: Uint8Array): bigint {
  if (owner !== RAYDIUM_CLMM_DEVNET_PROGRAM_ID) refuse("ReaderWrongOwner");
  if (data.length !== CLMM_LEN) refuse("ReaderBadLayout");
  if (!bytesEqual(data.subarray(0, 8), CLMM_DISCRIMINATOR)) refuse("ReaderBadLayout");
  const side = solSide(
    decodeAddress(at(data, CLMM_FEES_AT.mint0).take(32)),
    decodeAddress(at(data, CLMM_FEES_AT.mint1).take(32)),
  );
  return at(data, side === "first" ? CLMM_FEES_AT.fees0 : CLMM_FEES_AT.fees1).u64();
}
