/**
 * Purpose: the question key of V5-PROGRAM-SPEC section 5.9, the kit's own oracle with node's SHA-256, apart from the
 *          SDK's pure-TypeScript `questionKey` (packages/sdk/src/read/math/question.ts), so a test that compares the two
 *          checks both against programs/brot-markets/src/math/question.rs; a marker written into the world; and the
 *          kit's `creator_cancel_campaign` (section 5.10).
 * Version: 0.0.2 (Sprint 46: kind 10 leaves the deadline out too)
 * Sprint:  24 (one campaign per question); 46
 *
 * The bytes hashed, in order: the kind and the direction bytes, the metric account's 32 bytes, the target as i128
 * little-endian, the deadline rounded down to the grid as i64 little-endian (left out for the epoch kinds), the
 * epoch as u64 little-endian, and the currency byte (0, `Sol`).
 */
import { createHash } from "node:crypto";

import {
  getAddressEncoder,
  getProgramDerivedAddress,
  lamports,
  type Address,
  type Instruction,
  type TransactionSigner,
} from "@solana/kit";

import { data, eventSlots, ix, rw, signer } from "./instructions";
import { decode, encode } from "./layouts";
import * as P from "./program";
import { accountData, type World } from "./setup";
import { CAMPAIGN } from "./structs";
import { QUESTION_MARKER } from "./structs-v5";

/** What an opening asks, as the kit names it. */
export type QuestionOf = {
  kind: number;
  direction: number;
  metric: Address;
  target: bigint;
  deadlineAt: bigint;
  epoch: bigint;
  currency?: number;
};

const littleEndian = (value: bigint, bytes: number) => {
  const out = new Uint8Array(bytes);
  let rest = BigInt.asUintN(bytes * 8, value);
  for (let i = 0; i < bytes; i++) {
    out[i] = Number(rest & 0xffn);
    rest >>= 8n;
  }
  return out;
};

/** The deadline rounded down to `grid` seconds (Euclid's remainder, as the program's `rem_euclid`). */
export const onGrid = (deadlineAt: bigint, grid: number) => {
  const g = BigInt(grid);
  return deadlineAt - (((deadlineAt % g) + g) % g);
};

/**
 * The question key: SHA-256 of the question's bytes at `grid` (300 s, the schedule's default); the two epoch kinds
 * (StakePoolTvlAtLeast, StakeAtLeast) leave the deadline out (Ronaldo, 2026-10-25, the audit's F-2).
 */
export function questionKeyOf(q: QuestionOf, grid = 300): Uint8Array {
  // Sprint 46: kind 10 (`StakeShareAtLeast`) is read in its epoch too (QUESTION-FORMATS-SPEC section 5.3).
  const epochKinds: number[] = [
    P.ReaderKind.StakePoolTvlAtLeast,
    P.ReaderKind.StakeAtLeast,
    P.ReaderKind.StakeShareAtLeast,
  ];
  const byEpoch = epochKinds.includes(q.kind);
  const hash = createHash("sha256")
    .update(Uint8Array.of(q.kind, q.direction))
    .update(getAddressEncoder().encode(q.metric) as Uint8Array)
    .update(littleEndian(q.target, 16));
  if (!byEpoch) hash.update(littleEndian(onGrid(q.deadlineAt, grid), 8));
  hash.update(littleEndian(q.epoch, 8)).update(Uint8Array.of(q.currency ?? 0));
  return new Uint8Array(hash.digest());
}

/** The marker of the question `q` asks: `["question", key]`. */
export const questionMarkerOf = (q: QuestionOf, grid = 300) => P.questionPda(questionKeyOf(q, grid));

/** The marker `campaign` stored at opening (`Campaign.question`, zero for a campaign injected without one). */
export const storedQuestion = (w: World, campaign: Address): Address =>
  decode(CAMPAIGN, accountData(w, campaign)).question as Address;

/**
 * A `QuestionMarker` for `campaign` written straight into the world at the PDA of `key`, with its rent, as an opening
 * leaves it (tag 8, version 1, the canonical bump); returns its address. The campaign's `question` must name it.
 */
export async function injectMarker(w: World, campaign: Address, key: Uint8Array): Promise<Address> {
  const [address, bump] = await getProgramDerivedAddress({
    programAddress: P.PROGRAM_ID,
    seeds: [new TextEncoder().encode("question"), key],
  });
  const data = encode(QUESTION_MARKER, { tag: 8, version: 1, bump, campaign, key_hash: key });
  w.client.svm.setAccount({
    address,
    data,
    executable: false,
    lamports: lamports(w.client.svm.minimumBalanceForRentExemption(BigInt(data.length))),
    programAddress: P.PROGRAM_ID,
    space: BigInt(data.length),
  });
  return address;
}

/** `creator_cancel_campaign` (37): the canceller signs; the config and the campaign are writable. */
export async function cancelCampaignIx(canceller: TransactionSigner, campaign: Address): Promise<Instruction> {
  const accounts = [signer(canceller), rw(await P.configPda()), rw(campaign), ...eventSlots()];
  return ix(accounts, data(P.IX.CREATOR_CANCEL_CAMPAIGN));
}
