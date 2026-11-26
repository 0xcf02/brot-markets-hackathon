/**
 * Purpose: a pot move's token tail in the signed-bytes summary (split from ./summary-pot.ts in Sprint 51's fix round): how long the tail is
 *          by instruction (the program, the mint, the pot's token vault, then the move's own), whose own USDC account pays it, the checks of
 *          its shape, of the pot's token vault, of the payer's own account and of a voucher join's held account, all derived here, and the
 *          subjects an opening names. The words are ./summary-pot-words.ts's.
 * Version: 0.1.0
 * Sprint:  49 (lane qw); 51
 */
import { AccountRole, getAddressEncoder, type Address } from "@solana/kit";

import { BrotMarketsInstruction as B } from "../idl/generated/programs";
import { Origin } from "../idl/generated/types";
import { SEEDS, SPL_TOKEN_PROGRAM_ID } from "../read/constants";
import { ATA_PROGRAM_ID } from "../read/constants-v1";
import { findPdaSync, tailShapeProblem } from "./summary-vault";

type Meta = { address: Address; role: AccountRole };
type Slots = Record<string, { address: string }>;
const utf8 = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));
const key = (at: string) => getAddressEncoder().encode(at as Address) as Uint8Array;

/**
 * The token tail's length, by instruction: the program, the mint, the pot's token vault, then the move's own. An opening
 * takes the payer's account only when it is paid (`opening.rs`: `tail_len = if origin == Paid { 4 } else { 3 }`).
 */
export const TAIL: Partial<Record<B, number>> = {
  [B.PotOpen]: 4,
  [B.HousePotOpen]: 3,
  [B.PotJoin]: 4,
  [B.PotVoucherJoin]: 5,
  [B.PotAddPrize]: 4,
};
export const tailLength = (type: B, d: Record<string, any>) =>
  type === B.PotOpen && d.origin !== Origin.Paid ? 3 : TAIL[type]!;
/** The signer whose own USDC account pays a move, by the slot that names it. */
const PAYER: Partial<Record<B, string>> = {
  [B.PotOpen]: "creator",
  [B.PotJoin]: "baker",
  [B.PotVoucherJoin]: "baker",
  [B.PotAddPrize]: "sponsor",
};

/** The subjects an opening names (`asked.subject_count` of the ten). */
export const askedSubjects = (
  d: Record<string, any>,
): { source: number; field: number; group: number; direction: number; feedIndex: number }[] =>
  d.asked.subjects.slice(0, Math.min(d.asked.subjectCount, 10));

/** Why a pot move's token tail is not the pot's own, or `null`: its shape, the pot's token vault, the payer's account. */
export function tailProblem(type: B, a: Slots, tail: readonly Meta[], length: number): string | null {
  const shape = tailShapeProblem(tail, length);
  if (shape) return shape;
  const vault = findPdaSync([utf8(SEEDS.vaultToken), key(a.pot.address)]);
  if (vault === null || tail[2]!.address !== vault)
    return `the token tail's third account is not the pot's token vault (${vault ?? "none derivable"})`;
  // The payer's own account is held on every USDC move that has one; only a credit or a house opening (tail of three) has none.
  const owner = PAYER[type] && !(type === B.PotOpen && length === 3) ? a[PAYER[type]!]?.address : undefined;
  if (!owner) return null;
  const ata = findPdaSync([key(owner), key(SPL_TOKEN_PROGRAM_ID), key(tail[1]!.address)], ATA_PROGRAM_ID);
  if (tail[3]!.address !== ata) return `the token tail's fourth account is not ${owner}'s own USDC account (${ata})`;
  // A voucher join's fifth account is the voucher's own held token account, which the program closes (Sprint 50, I-5).
  if (type !== B.PotVoucherJoin) return null;
  const held = findPdaSync([utf8(SEEDS.vaultToken), key(a.voucher.address)]);
  return held !== null && tail[4]!.address === held
    ? null
    : `the token tail's fifth account is not the voucher's own token account (${held ?? "none derivable"})`;
}
