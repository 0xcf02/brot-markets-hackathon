/**
 * Purpose: a kind 19 campaign's Cake as the program reads it (QUESTION-FORMATS-SPEC 1.0.3 sections 3.3, 3.4, 4.1 and
 *          7.9): `viewCake`, the read with every check of the loaders but the PDA (state/cake/access.rs `view`); the two
 *          record marks the program keeps in its reserve (`stale`, `exponent_changed`); the join lock (`locked`), the
 *          result `resolve_campaign` records (`decision_of`), `LateRule::of`'s kind 19 arm (`late_arm`), and the house
 *          demonstration's refusal at the four joins (`operators_cannot_join`). Mirrors
 *          programs/brot-markets/src/readers/cake_answer.rs; tests/sdk/rust-bodies-pinned-47.ts pins each body (contract-mirrors).
 * Version: 0.1.0
 * Sprint:  47 (lane qw: the Cake and kind 19)
 *
 * The devnet build's account only (./clusters.ts). The view's refusals are the program's (`WrongOwner`, `WrongLength`,
 * `WrongTag`, `WrongLayoutVersion`), thrown as refusals so a join's preview names them as the join would. Kind 19's
 * `observed` is the winners' bits (zero on a void) [PROP of lane qp], never a measured value: no page shows it as one.
 */
import { getCakeDecoder, type Cake } from "../idl/generated/accounts";
import { CakeState, Outcome, ReaderKind, SubjectSource, VoidReason } from "../idl/generated/types";
import type { Campaign, GlobalConfig, RawAccount } from "./accounts";
import { isTeamKey } from "./accounts";
import { PROGRAM_ID } from "./constants";
import { ACCOUNT_LEN_QUESTIONS, ACCOUNT_TAG_QUESTIONS, LAYOUT_VERSION_QUESTIONS } from "./constants-questions";
import { refuse } from "./errors";
import { QUESTION_CONSTANTS } from "./questions-constants";

/** Where the reserve starts in the 2,048-byte Cake: its last 107 bytes (section 4.1). */
export const CAKE_RESERVE_AT = ACCOUNT_LEN_QUESTIONS.cake - 107;

/** `view`: owner, length, tag and layout version, in the program's order; the PDA is the caller's to tie. */
export function viewCake(account: RawAccount): Cake {
  if (account.owner !== PROGRAM_ID) refuse("WrongOwner");
  if (account.data.length !== ACCOUNT_LEN_QUESTIONS.cake) refuse("WrongLength");
  if (account.data[0] !== ACCOUNT_TAG_QUESTIONS.cake) refuse("WrongTag");
  if (account.data[1] !== LAYOUT_VERSION_QUESTIONS.cake) refuse("WrongLayoutVersion");
  return getCakeDecoder().decode(account.data);
}

/** Where the two marks lie in the reserve (`STALE_AT`, `EXPONENT_CHANGED_AT`), held to access.rs by a contract test. */
export const CAKE_MARK_AT = { stale: 0, exponentChanged: 4 } as const;

/** The reserve's u32 at `at`, little-endian; zero past its end (`mask_at`). */
function maskAt(reserved: Uint8Array | ArrayLike<number>, at: number): number {
  if (reserved.length < at + 4) return 0;
  return (reserved[at] | (reserved[at + 1] << 8) | (reserved[at + 2] << 16) | (reserved[at + 3] << 24)) >>> 0;
}

/**
 * The two record marks (state/cake/access.rs): bit `2 × subject` a baseline, `+ 1` a measure. `stale`, a price record
 * whose update came more than 60 s after its moment; `exponentChanged`, a measure in another exponent than its
 * baseline. `cake_resolve` voids on either (`StaleFeed`, `ExponentChanged`).
 */
export const cakeMarks = (cake: Pick<Cake, "reserved">) => ({
  stale: maskAt(cake.reserved, CAKE_MARK_AT.stale),
  exponentChanged: maskAt(cake.reserved, CAKE_MARK_AT.exponentChanged),
});

/** Where a race's three liveness masks lie in the reserve (`LIVE_MADE_AT`, `LIVE_STALE_AT`, `LIVE_EXPONENT_AT`; state/cake/access.rs). */
export const CAKE_LIVE_AT = { made: 8, stale: 12, exponentChanged: 16 } as const;

/**
 * A race's liveness record at its deadline (Sprint 52, part B; `cake_record` what 5): bit `i` of each mask is subject `i`. `made`, the
 * subject's first update at or after the deadline was recorded; `stale`, it came more than 60 s late (no price at the deadline);
 * `exponentChanged`, it came in another exponent than the subject's record. They are not `recorded` bits: a reader of the records,
 * `infoAt` or the touch book sees nothing of them. `cake_resolve` pays "none" only when every price subject is `made`.
 */
export const cakeLiveness = (cake: Pick<Cake, "reserved">) => ({
  made: maskAt(cake.reserved, CAKE_LIVE_AT.made),
  stale: maskAt(cake.reserved, CAKE_LIVE_AT.stale),
  exponentChanged: maskAt(cake.reserved, CAKE_LIVE_AT.exponentChanged),
});

/** A record's bit in `recorded` and in the marks (`record_sources::bit`): zero past bit 31, as `checked_shl`. */
export function recordBit(subject: number, what: "baseline" | "measure"): number {
  const index = subject * 2 + (what === "measure" ? 1 : 0);
  return index < 32 ? (1 << index) >>> 0 : 0;
}

/** Whether `mask` holds `bit` (both u32). */
export const hasBit = (mask: number, bit: number): boolean => (mask & bit) >>> 0 !== 0;

/** The subjects in use, in order (`used_subjects`). */
export const usedSubjects = (cake: Pick<Cake, "subjects" | "subjectCount">) =>
  cake.subjects.slice(0, Math.min(cake.subjectCount, cake.subjects.length));

/** Whether any subject in use reads `source` (`reads`). */
export const cakeReads = (cake: Pick<Cake, "subjects" | "subjectCount">, source: SubjectSource): boolean =>
  usedSubjects(cake).some((s) => s.source === source);

/** The house demonstration's flag (`CAKE_FLAG_HOUSE_DEMO`): its operators set, opened through the house only. */
export const cakeIsDemo = (cake: Pick<Cake, "flags">): boolean =>
  (cake.flags & QUESTION_CONSTANTS.CAKE_FLAG_HOUSE_DEMO) !== 0;

/** The manipulable flag (`CAKE_FLAG_MANIPULABLE`): a stake pool subject, which a donation to its reserve moves. */
export const cakeIsManipulable = (cake: Pick<Cake, "flags">): boolean =>
  (cake.flags & QUESTION_CONSTANTS.CAKE_FLAG_MANIPULABLE) !== 0;

/**
 * `locked`: the join lock by the Clock alone. A Cake no longer `Open`; a stake pool's yield from E1 − 1's start, its
 * size from E1's (section 3.4: E1 − 1's first update writes the rate E1 reads); prices never, since their measure is
 * the deadline's and entries close before it.
 */
export function cakeLocked(
  cake: Pick<Cake, "state" | "content" | "subjects" | "subjectCount">,
  epoch: bigint,
): boolean {
  if (cake.state !== CakeState.Open) return true;
  const e1 = cake.content.epochEnd;
  const beforeE1 = e1 > 0n ? e1 - 1n : 0n;
  return (
    (cakeReads(cake, SubjectSource.StakePoolYield) && epoch >= beforeE1) ||
    (cakeReads(cake, SubjectSource.StakePoolSize) && epoch >= e1)
  );
}

/** What `resolve_campaign` records from a Cake (`decision_of`): not yet, or the outcome with its reading. */
export type CakeDecision =
  | { decided: false }
  | { decided: true; outcome: Outcome; voidReason: VoidReason; observed: bigint; publishTime: bigint };

/** `decision_of`: `Open` is not yet; resolved, YES when answer 0 won, else NO; void, the Cake's reason, observed 0. */
export function cakeDecision(cake: Pick<Cake, "state" | "winners" | "voidReason" | "infoAt">): CakeDecision {
  const reading = { observed: BigInt(cake.winners), publishTime: cake.infoAt };
  switch (cake.state) {
    case CakeState.Open:
      return { decided: false };
    case CakeState.Resolved: {
      const outcome = (cake.winners & 1) !== 0 ? Outcome.Yes : Outcome.No;
      return { decided: true, outcome, voidReason: VoidReason.None, ...reading };
    }
    case CakeState.Void:
      return { decided: true, outcome: Outcome.Void, voidReason: cake.voidReason, ...reading, observed: 0n };
    default:
      return refuse("BadAccountData");
  }
}

/** `late_arm`: a YES whose Cake gave a crossing time (`info_at`, stored as `publish_time`), only when it is not zero. */
export const cakeLateArm = (outcome: Outcome, kind: number, publishTime: bigint): boolean =>
  outcome === Outcome.Yes && kind === ReaderKind.CakeAnswer && publishTime !== 0n;

/**
 * Whether a resolved kind 19 campaign agrees with its Cake, as `recheck` and the keeper's standby read it (a definite
 * answer [ORCH 2026-11-24]): only when the Cake is decided and gives exactly the outcome, reason, `observed` and
 * `publish_time` stored; a Cake not read never agrees. `recheck` treats a signer's void as every kind does, before this
 * (red team M6).
 */
export function cakeAgrees(
  campaign: Pick<Campaign, "outcome" | "voidReason" | "observedValue" | "publishTime">,
  cake: Pick<Cake, "state" | "winners" | "voidReason" | "infoAt"> | null,
): boolean {
  const d = cake === null ? null : cakeDecision(cake);
  if (!d?.decided) return false;
  return (
    d.outcome === campaign.outcome &&
    d.voidReason === campaign.voidReason &&
    d.observed === campaign.observedValue &&
    d.publishTime === campaign.publishTime
  );
}

const ZERO = "11111111111111111111111111111111";

/**
 * `operators_cannot_join` (section 7.9): on a kind 19 campaign whose Cake is a house demonstration, the house opener
 * (the config's role and the campaign's own opener), the admin, the team keys and the Cake's operator keys are refused
 * (`OperatorCannotJoin`, Q-14). Any other campaign passes: a wallet keeps both sides (Q-17b reversed).
 */
export function operatorRefused(
  campaign: Pick<Campaign, "kind" | "creator">,
  cake: Pick<Cake, "flags" | "operators">,
  config: Pick<GlobalConfig, "roles" | "admin" | "team" | "teamLen">,
  baker: string,
): boolean {
  if (campaign.kind !== ReaderKind.CakeAnswer || !cakeIsDemo(cake)) return false;
  const named = (key: string) => key !== ZERO && key === baker;
  return (
    named(config.roles.houseOpener) ||
    named(campaign.creator) ||
    named(config.admin) ||
    isTeamKey(config as GlobalConfig, baker) ||
    cake.operators.some(named)
  );
}
