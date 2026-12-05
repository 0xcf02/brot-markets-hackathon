/**
 * Purpose: a counter subject's reads on a Cake (QUESTION-FORMATS-SPEC 1.0.6 sections 3.2 and 3.4; Sprint 54's source 6, 8 and 11 subjects,
 *          questions 56, 61, 62, 67, 70, 81 and 100): a DAMM v2 pool's four fee counters, a CLMM pool's two totals and a Kamino vault's
 *          three cumulative fees, read as the program reads them at birth (`counterAtBirth`: the baseline, with the mint the counter counts
 *          in and the rows a counter must pass) and at a record (`counterMeasure`: the value alone). Mirrors
 *          programs/brot-markets/src/instructions/cakes/counters_birth.rs (`read`, `defined_mode`, `moves`, `charges`, `vault_mint`) over
 *          readers/values/{damm_v2_fees,damm_v2_live,clmm_fees,kamino_vault_fees}.rs.
 * Version: 0.1.0
 * Sprint:  55 (lane qw; the counters were built in Sprint 54 by lane qp, the fix round's rows included)
 *
 * In the program's order, each its own error: the reader's owner, size and discriminator (`ReaderWrongOwner`, `ReaderBadLayout`); on a DAMM
 * v2 pool a mode past the program's last (`ReaderBadLayout`), a token A counter under any mode but 0 (`AnswerImpossibleAtBirth`: it never
 * moves) and, for a protocol counter (fields 2 and 3), the pool disabled, sharing no fees or activating by time after the deadline
 * (`AnswerImpossibleAtBirth`); on a vault a performance counter of a vault that charges none (`AnswerImpossibleAtBirth`). A counter above
 * `i128::MAX` is `MathOverflow`. Sprint 55 closed what the program carried: a LP counter (fields 0 and 1) of a disabled pool or one that
 * activates after the deadline (`Fees::is_running`), a CLMM pool whose swap bit is set (`Totals::swap_enabled`) and a vault's management counter
 * under a zero management fee are each `AnswerImpossibleAtBirth` too.
 */
import { getAddressDecoder, type Address } from "@solana/kit";

import { bytesEqual } from "../bytes";
import { DAMM_V2_PROGRAM_ID } from "../constants";
import { refuse } from "../errors";
import { SubjectSource } from "../../idl/generated/types";
import { Cursor } from "./cursor";
import { FRACTION_BITS, KAMINO_VAULT_PROGRAM_ID, VAULT_DISCRIMINATOR, VAULT_LEN } from "./house-readers";
import {
  BOTH_TOKENS,
  BY_TIMESTAMP,
  CLMM_DISCRIMINATOR,
  CLMM_FEES_AT,
  CLMM_LEN,
  CLMM_OWNERS,
  DAMM_DISCRIMINATOR,
  DAMM_FEES_AT,
  DAMM_LEN,
  DAMM_LIVE_AT,
  LAST_MODE,
  SWAP_DISABLED,
} from "./pool-counters";

/** `counters::last_field`: the greatest field a counter source has (a DAMM v2 pool 3, a vault 2, a CLMM pool 1); 0 for any other source. */
export function counterLastField(source: number): number {
  if (source === SubjectSource.DammV2Fees) return 3;
  if (source === SubjectSource.KaminoVaultFees) return 2;
  return source === SubjectSource.ClmmFees ? 1 : 0;
}

/** `counters::is_counter`: the sources a Cake reads as counters (6, 8 and 11; source 7 stays closed). */
export const isCounterSource = (source: number): boolean =>
  source === SubjectSource.DammV2Fees || source === SubjectSource.ClmmFees || source === SubjectSource.KaminoVaultFees;

/** The offsets `readers/values/kamino_vault_fees.rs` pins beside kind 17's: the other two cumulative counters, the vault's token mint and its management fee. */
export const VAULT_COUNTERS_AT = {
  interest: 58_480,
  management: 58_496,
  performance: 58_512,
  tokenMint: 80,
  managementFeeBps: 264,
} as const;
/** `readers/values/damm_v2_fees.rs`: `total_lp_{a,b}_fee` (u128) beside the protocol counters `DAMM_FEES_AT` holds. */
const DAMM_LP_AT = { a: 568, b: 584 } as const;
/** `i128::MAX`: a counter past it is `MathOverflow`. */
const I128_MAX = (1n << 127n) - 1n;
/** A cursor at `offset` of `data`, which the whole-account check has already sized. */
function at(data: Uint8Array, offset: number): Cursor {
  const cursor = new Cursor(data);
  cursor.skip(offset);
  return cursor;
}
const address = (data: Uint8Array, offset: number): Address => getAddressDecoder().decode(at(data, offset).take(32));
const u128At = (data: Uint8Array, offset: number): bigint => at(data, offset).u128();

/** A counter read: its value (whole token units) and the mint it counts in. */
export type CounterRead = { value: bigint; mint: Address };

function dammFields(owner: string, data: Uint8Array) {
  if (owner !== DAMM_V2_PROGRAM_ID) refuse("ReaderWrongOwner");
  if (data.length !== DAMM_LEN) refuse("ReaderBadLayout");
  if (!bytesEqual(data.subarray(0, 8), DAMM_DISCRIMINATOR)) refuse("ReaderBadLayout");
  return {
    values: [
      u128At(data, DAMM_LP_AT.a),
      u128At(data, DAMM_LP_AT.b),
      at(data, DAMM_FEES_AT.protocolA).u64(),
      at(data, DAMM_FEES_AT.protocolB).u64(),
    ],
    mints: [address(data, DAMM_FEES_AT.mintA), address(data, DAMM_FEES_AT.mintB)],
    mode: at(data, DAMM_FEES_AT.collectFeeMode).u8(),
  };
}

/**
 * `Fees::is_running`: enabled and (when it activates by time) activated by the deadline, each `AnswerImpossibleAtBirth`: what a LP counter needs
 * to move at all. `Fees::is_live` adds the protocol share, which a protocol counter (fields 2 and 3) needs.
 */
function dammIsRunning(data: Uint8Array, deadlineAt: bigint, sharing: boolean): void {
  if (at(data, DAMM_LIVE_AT.poolStatus).u8() !== 0) refuse("AnswerImpossibleAtBirth");
  if (sharing && at(data, DAMM_LIVE_AT.protocolFeePercent).u8() === 0) refuse("AnswerImpossibleAtBirth");
  const byTime = at(data, DAMM_LIVE_AT.activationType).u8() === BY_TIMESTAMP;
  // `i64::try_from(activation_point).map_or(true, |at| at > deadline_at)`: a point past an i64 is late.
  const point = at(data, DAMM_LIVE_AT.activationPoint).u64();
  if (byTime && (point > 0x7fff_ffff_ffff_ffffn || point > deadlineAt)) refuse("AnswerImpossibleAtBirth");
}

function clmmFields(owner: string, data: Uint8Array) {
  if (!CLMM_OWNERS.includes(owner)) refuse("ReaderWrongOwner");
  if (data.length !== CLMM_LEN) refuse("ReaderBadLayout");
  if (!bytesEqual(data.subarray(0, 8), CLMM_DISCRIMINATOR)) refuse("ReaderBadLayout");
  return {
    values: [at(data, CLMM_FEES_AT.fees0).u64(), at(data, CLMM_FEES_AT.fees1).u64()],
    mints: [address(data, CLMM_FEES_AT.mint0), address(data, CLMM_FEES_AT.mint1)],
  };
}

function vaultFields(owner: string, data: Uint8Array) {
  if (owner !== KAMINO_VAULT_PROGRAM_ID) refuse("ReaderWrongOwner");
  if (data.length !== VAULT_LEN) refuse("ReaderBadLayout");
  if (!bytesEqual(data.subarray(0, 8), VAULT_DISCRIMINATOR)) refuse("ReaderBadLayout");
  return {
    values: [VAULT_COUNTERS_AT.performance, VAULT_COUNTERS_AT.management, VAULT_COUNTERS_AT.interest].map(
      (offset) => u128At(data, offset) >> FRACTION_BITS,
    ),
    performanceFeeBps: at(data, 256).u64(),
    managementFeeBps: at(data, VAULT_COUNTERS_AT.managementFeeBps).u64(),
  };
}

/** The value a counter's field names, `MathOverflow` past `i128::MAX` (`i128::try_from`). */
function checked(value: bigint | undefined): bigint {
  if (value === undefined) return refuse("CakeContentInvalid");
  return value > I128_MAX ? refuse("MathOverflow") : value;
}

/** `counters_birth::read`: the subject's counter at birth and the mint it counts in, with the rows of the module documentation. */
export function counterAtBirth(
  source: number,
  owner: string,
  data: Uint8Array,
  field: number,
  deadlineAt: bigint,
): CounterRead {
  if (source === SubjectSource.DammV2Fees) {
    const pool = dammFields(owner, data);
    // `defined_mode`, then `moves`: a token A counter (an even field) moves only when the pool books fees in A (mode 0).
    if (pool.mode > LAST_MODE) refuse("ReaderBadLayout");
    if (field % 2 === 0 && pool.mode !== BOTH_TOKENS) refuse("AnswerImpossibleAtBirth");
    dammIsRunning(data, deadlineAt, field >= 2);
    return { value: checked(pool.values[field]), mint: pool.mints[field % 2]! };
  }
  if (source === SubjectSource.KaminoVaultFees) {
    const vault = vaultFields(owner, data);
    // `charges`: a performance counter of a vault that charges no performance fee never moves, nor a management counter of one that charges none.
    if ((field === 0 && vault.performanceFeeBps === 0n) || (field === 1 && vault.managementFeeBps === 0n))
      refuse("AnswerImpossibleAtBirth");
    return { value: checked(vault.values[field]), mint: address(data, VAULT_COUNTERS_AT.tokenMint) };
  }
  const totals = clmmFields(owner, data);
  // `swap_enabled`: a pool whose swap is disabled charges no fee.
  if ((at(data, CLMM_FEES_AT.status).u8() & SWAP_DISABLED) !== 0) refuse("AnswerImpossibleAtBirth");
  return { value: checked(totals.values[field]), mint: totals.mints[field === 0 ? 0 : 1]! };
}

/** `measured`: the counter's value alone, as `cake_record` reads it (the reader's own owner, size and discriminator, then the field). */
export function counterMeasure(source: number, owner: string, data: Uint8Array, field: number): bigint {
  if (source === SubjectSource.DammV2Fees) return checked(dammFields(owner, data).values[field]);
  if (source === SubjectSource.KaminoVaultFees) return checked(vaultFields(owner, data).values[field]);
  return checked(clmmFields(owner, data).values[field]);
}
