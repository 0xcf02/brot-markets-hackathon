/**
 * Purpose: the three accounts kinds 15, 17 and 18 read, parsed the way the program parses them, owner first: a pepper_curve `Curve`
 *          (kind 15, `PepperGraduated`), a Kamino Vaults `VaultState` (kind 17, `KaminoVaultFeesAtLeast`) and the hub's `BurnState`
 *          (kind 18, `HubBurnedAtLeast`). Mirrors programs/brot-markets/src/readers/values/{pepper_curve,kamino_vault_fees,hub_burns}.rs
 *          and the minimum distances of constants/house_readers.rs. Kind 16 (a Kamino reserve's fees) is NOT here: its field falls when
 *          anyone redeems the fees, so the program keeps it closed (QUESTION-FORMATS-SPEC section 3.2).
 * Version: 0.1.0
 * Sprint:  54 (lane qw; the readers were built in Sprint 54 by lane qp-b)
 *
 * Each refuses with the reader's own errors, in the program's order: `ReaderWrongOwner` before a byte is read, then `ReaderBadLayout`
 * (the size, then the discriminator, then a byte past its range). Real bytes: the curve's are devnet's only (three captured, all
 * Bonding), the vault's mainnet's only (both captured hold performance_fee_bps 0), the burn state's both clusters'.
 */
import { address, type Address } from "@solana/kit";

import { refuse } from "../errors";
import { bytesEqual } from "../bytes";
import { Cursor } from "./cursor";

/** pepper_curve, owner of a `Curve` (`PEPPER_CURVE_PROGRAM_ID`); Kamino Vaults (`KAMINO_VAULT_PROGRAM_ID`); the hub (`HUB_PROGRAM_ID`). */
export const PEPPER_CURVE_PROGRAM_ID = address("CDPwGWGWbAE8FL5f2oVdzfkTutrnsKJcAcgqWktC3dwZ");
export const KAMINO_VAULT_PROGRAM_ID = address("KvauGMspG5k6rtzrqqn7WNn3oZdyKqLKwK2XWQ8FLjd");
export const HUB_PROGRAM_ID = address("7c5oPs9GvX8vrC5jVFketNx1ZLuPs7HeH8Qc4XJx7b7i");

/** Row 3's minimum distances, in bps (`constants/house_readers.rs`; kind 15 of the curve's threshold, 17 and 18 of the counter). */
export const MIN_DISTANCE_BPS_HOUSE = { pepper: 1_000, kaminoVault: 100, hubBurn: 100 } as const;

/** A `Curve`: 196 bytes, `sha256("account:Curve")[..8]`. */
const CURVE_DISCRIMINATOR = [0xbf, 0xb4, 0xf9, 0x42, 0xb4, 0x47, 0x33, 0xb6] as const;
const CURVE_LEN = 196;
export const PEPPER_CURVE_AT = { phase: 72, cpmmSeed: 81, realSol: 137, paused: 177, graduatedAt: 186 } as const;
/** The phase byte: 0 Bonding, 1 Graduating (the curve is full), 2 Graduated (its keeper stamped it). */
const GRADUATING = 1;
const GRADUATED = 2;

/** A `VaultState`: 62,552 bytes, `sha256("account:VaultState")[..8]`. */
export const VAULT_DISCRIMINATOR = [0xe4, 0xc4, 0x52, 0xa5, 0x62, 0xd2, 0xeb, 0x98] as const;
export const VAULT_LEN = 62_552;
export const KAMINO_VAULT_AT = { decimals: 112, performanceFeeBps: 256, perfFees: 58_512 } as const;
/** A scaled fraction (`_sf`) holds 60 fractional bits: the whole token units are its floor (`whole_units`). */
export const FRACTION_BITS = 60n;

/** A hub `BurnState`: 113 bytes, `sha256("account:BurnState")[..8]`. */
const BURN_DISCRIMINATOR = [0x15, 0x9d, 0xd6, 0xec, 0xb0, 0x85, 0x46, 0x34] as const;
const BURN_LEN = 113;
export const HUB_BURN_AT = { totalHubBurned: 40 } as const;

/** A cursor at `offset` of `data`, which the whole-account check has already sized. */
function at(data: Uint8Array, offset: number): Cursor {
  const cursor = new Cursor(data);
  cursor.skip(offset);
  return cursor;
}

/** `owned_by`, then `whole_account`, then `has_discriminator`. */
function whole(
  owner: string,
  expected: Address,
  data: Uint8Array,
  len: number,
  discriminator: readonly number[],
): void {
  if (owner !== expected) refuse("ReaderWrongOwner");
  if (data.length !== len) refuse("ReaderBadLayout");
  if (!bytesEqual(data.subarray(0, 8), discriminator)) refuse("ReaderBadLayout");
}

/** What the reader takes from a curve (`read_curve`). */
export type PepperCurve = {
  phase: number;
  /** The SOL the curve must collect to graduate, in lamports (kind 15's target). */
  cpmmSeed: bigint;
  /** The SOL collected so far; the program zeroes it when it releases the SOL at graduation. */
  realSol: bigint;
  paused: boolean;
  /** The cluster's clock when `graduate` ran; 0 until then (an i64: negative is no time). */
  graduatedAt: bigint;
};

/** `read_curve`: the owner, exactly 196 bytes, the discriminator; a phase past 2 or a `paused` byte past 1 is `ReaderBadLayout`. */
export function readPepperCurve(owner: string, data: Uint8Array): PepperCurve {
  whole(owner, PEPPER_CURVE_PROGRAM_ID, data, CURVE_LEN, CURVE_DISCRIMINATOR);
  const phase = at(data, PEPPER_CURVE_AT.phase).u8();
  const paused = at(data, PEPPER_CURVE_AT.paused).u8();
  if (phase > GRADUATED || paused > 1) refuse("ReaderBadLayout");
  return {
    phase,
    cpmmSeed: at(data, PEPPER_CURVE_AT.cpmmSeed).u64(),
    realSol: at(data, PEPPER_CURVE_AT.realSol).u64(),
    paused: paused === 1,
    graduatedAt: at(data, PEPPER_CURVE_AT.graduatedAt).i64(),
  };
}

/** The curve stopped trading: full (Graduating) or graduated (`completed`, kind 15's join lock). */
export const pepperCompleted = (curve: Pick<PepperCurve, "phase">): boolean => curve.phase >= GRADUATING;
/** The curve graduated: its keeper wrote the stamp (`graduated`). */
export const pepperGraduated = (curve: Pick<PepperCurve, "phase">): boolean => curve.phase === GRADUATED;

/** The stamp as `stamped` hands it to `stamped_resolution`: only a graduated curve has one, and a negative stamp is no time (0). */
export const pepperStamp = (curve: PepperCurve): bigint | null =>
  pepperGraduated(curve) ? (curve.graduatedAt < 0n ? 0n : curve.graduatedAt) : null;

/** A vault's `read_fees`, as kind 17 uses it. */
export type KaminoVaultFees = { decimals: bigint; performanceFeeBps: bigint; performance: bigint };

export function readKaminoVaultFees(owner: string, data: Uint8Array): KaminoVaultFees {
  whole(owner, KAMINO_VAULT_PROGRAM_ID, data, VAULT_LEN, VAULT_DISCRIMINATOR);
  return {
    decimals: at(data, KAMINO_VAULT_AT.decimals).u64(),
    performanceFeeBps: at(data, KAMINO_VAULT_AT.performanceFeeBps).u64(),
    performance: at(data, KAMINO_VAULT_AT.perfFees).u128() >> FRACTION_BITS,
  };
}

/** Kind 17's value (`performance_fees`): the performance fees charged so far, in whole token units. */
export const kaminoPerformanceFees = (owner: string, data: Uint8Array): bigint =>
  readKaminoVaultFees(owner, data).performance;

/**
 * Kind 17's value at an opening (`performance_fees_at_birth`): the same, for a vault that charges one. A vault whose
 * `performance_fee_bps` is 0 never charges, so its answer is NO from the start (`AnswerImpossibleAtBirth`).
 */
export function kaminoPerformanceFeesAtBirth(owner: string, data: Uint8Array): bigint {
  const fees = readKaminoVaultFees(owner, data);
  if (fees.performanceFeeBps === 0n) refuse("AnswerImpossibleAtBirth");
  return fees.performance;
}

/** Kind 18's value (`total_burned`, `read_burned`): the tokens burned so far, in the token's units. */
export function hubBurnedTotal(owner: string, data: Uint8Array): bigint {
  whole(owner, HUB_PROGRAM_ID, data, BURN_LEN, BURN_DISCRIMINATOR);
  return at(data, HUB_BURN_AT.totalHubBurned).u64();
}
