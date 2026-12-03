/**
 * Purpose: a kind 19 opening's Cake, as the opening checks it (QUESTION-FORMATS-SPEC 1.0.3 sections 4.1, 5.3, 7.9 and
 *          12): the reader's `validate_at_creation` (readers/cake_answer.rs: `fresh_state`, `fresh_slot`,
 *          `same_deadline`, `target_unused`), then `cake_opening.rs`'s read (`same_currency`, `demo_off_house`, each
 *          subject's source public for a wallet's opening, `public_subjects`) and attach (`payer_fresh`); and the Cake a
 *          `cake_create` in the same transaction writes, for the preview, which has no account to read yet
 *          (`wouldBeCake`: the content and subjects ./cake-create.ts checked, the payer, the slot, the flags).
 * Version: 0.1.0
 * Sprint:  47 (lane qw; the program lane's fix round, ORCH 2026-11-24)
 */
import type { Address } from "@solana/kit";

import { getCakeDecoder, getCakeEncoder, type Cake } from "../../idl/generated/accounts";
import { CakeState, Direction, VoidReason, type CakeContentArgs } from "../../idl/generated/types";
import type { GlobalConfig } from "../accounts";
import type { StoredSubject } from "../cake-key";
import { ACCOUNT_TAG_QUESTIONS, LAYOUT_VERSION_QUESTIONS } from "../constants-questions";
import { PROGRAM_ID } from "../constants";
import { refuse } from "../errors";
import { storedFormats } from "../formats";
import { R3_REVIEW_MIN_SECS } from "../ledger";
import { QUESTION_CONSTANTS } from "../questions-constants";

const ZERO = "11111111111111111111111111111111" as Address;
/** `AccountTag::Campaign`: a kind 19 Cake's owner tag. */
const CAMPAIGN_TAG = 2;

/** The reader's `validate_at_creation`: a fresh Cake (open, a campaign's, this slot), the campaign's deadline, no target. */
export function cakeFresh(
  cake: Pick<Cake, "state" | "ownerTag" | "createdSlot" | "content">,
  slot: bigint,
  deadlineAt: bigint,
  target: bigint,
): void {
  if (cake.state !== CakeState.Open || cake.ownerTag !== CAMPAIGN_TAG) refuse("CakeNotFresh");
  if (cake.createdSlot !== slot) refuse("CakeNotFresh");
  if (cake.content.deadlineAt !== deadlineAt) refuse("CakeMismatch");
  if (target !== 0n) refuse("UnusedArgumentNotZero");
}

/** `cake_opening.rs` `read` and `payer_fresh`: the currency, a demonstration through the house only, public sources. */
export function cakeOpening(
  cake: Pick<Cake, "content" | "flags" | "subjects" | "subjectCount" | "payer">,
  a: { currency: number; house: boolean; opener: string; config: Pick<GlobalConfig, "reserved"> },
): void {
  if (cake.content.currency !== a.currency) refuse("CakeMismatch");
  if (!a.house) {
    if ((cake.flags & QUESTION_CONSTANTS.CAKE_FLAG_HOUSE_DEMO) !== 0) refuse("SourceNotPublic");
    const section = storedFormats(a.config) ?? refuse("FormatsSectionUnset");
    for (const s of cake.subjects.slice(0, cake.subjectCount))
      if (((section.publicSources >>> s.source) & 1) === 0) refuse("SourceNotPublic");
  }
  if (cake.payer !== a.opener) refuse("CakeNotFresh");
}

/**
 * `cake_opening::review_floor` (Sprint 55): an R3 question's review is at least `R3_REVIEW_MIN_SECS` (24 hours, section 5.3, Q-11 [FD 2026-11-16]): the
 * schedule's window or that, whichever is longer; any other opening keeps the schedule's.
 */
export const reviewFloor = (cake: Pick<Cake, "flags"> | null, reviewWindowSecs: number): number =>
  cake !== null && (cake.flags & QUESTION_CONSTANTS.CAKE_FLAG_LEDGER) !== 0
    ? Math.max(reviewWindowSecs, R3_REVIEW_MIN_SECS)
    : reviewWindowSecs;

/** The Cake a `cake_create` signed by `payer` at `slot` writes, as the opening reads it (fields it reads; the rest zero). */
export function wouldBeCake(a: {
  owner: Address;
  payer: Address;
  slot: bigint;
  createdAt: bigint;
  format: number;
  content: CakeContentArgs;
  subjects: readonly StoredSubject[];
  operators?: readonly Address[];
  manipulable: boolean;
  /** An R3 question (`CAKE_FLAG_LEDGER`, Sprint 55): its review lasts at least 24 hours. */
  ledger?: boolean;
}): { cake: Cake; data: Uint8Array; owner: Address } {
  const operators = [...(a.operators ?? []), ZERO, ZERO].slice(0, 2);
  const manipulable = a.manipulable ? QUESTION_CONSTANTS.CAKE_FLAG_MANIPULABLE : 0;
  const ledger = a.ledger ? QUESTION_CONSTANTS.CAKE_FLAG_LEDGER : 0;
  const demo = operators.some((k) => k !== ZERO) ? QUESTION_CONSTANTS.CAKE_FLAG_HOUSE_DEMO : 0;
  const subject = (i: number) => {
    const s = a.subjects[i];
    return s
      ? { ...s, field: s.field ?? 0, direction: Direction.Above }
      : { source: 0, field: 0, group: 0, direction: Direction.Above, account: ZERO, feedId: new Uint8Array(32) };
  };
  const record = { baseline: 0n, measure: 0n, eventAt: 0n, baselineSlot: 0n, measureSlot: 0n, exponent: 0 };
  const data = getCakeEncoder().encode({
    ...{ tag: ACCOUNT_TAG_QUESTIONS.cake, version: LAYOUT_VERSION_QUESTIONS.cake, bump: 0, format: a.format },
    ...{ subjectCount: a.subjects.length, answerCount: 2, state: CakeState.Open, voidReason: VoidReason.None },
    ...{ flags: demo | manipulable | ledger, ownerTag: CAMPAIGN_TAG },
    ...{ owner: a.owner, content: a.content, subjects: Array.from({ length: 10 }, (_, i) => subject(i)) },
    ...{ creator: a.payer, payer: a.payer, priceGraceSecs: 0, counterGraceSecs: 0, minEntrySecs: 0 },
    ...{ minWindowSecs: 0, bookHoldSecs: 0, operators, createdAt: a.createdAt, createdSlot: a.slot },
    ...{ records: Array.from({ length: 10 }, () => record), recorded: 0, winners: 0, infoAt: 0n, eventAt: 0n },
    ...{ bookClosesAt: 0n, measured: 0n, radius: 0n, resolvedSlot: 0n, resolvedAt: 0n, seq: 0n },
    reserved: new Uint8Array(107),
  });
  const bytes = Uint8Array.from(data);
  return { cake: getCakeDecoder().decode(bytes), data: bytes, owner: PROGRAM_ID };
}
