/**
 * Purpose: a pot's review and contest in words, from the very bytes signed (QUESTION-FORMATS-SPEC 1.0.5 section 7.8; Sprint 49's
 *          63 to 67): one review and one contest for the whole question. A team void says which class its reason is and what
 *          that does to the opening fee; the contest's two stages say their own lengths, read from the pot when the screen
 *          has it (the pot copies `contest_stage1_secs` and `contest_stage2_secs` at opening), else "the length the pot copied
 *          at opening"; the re-read says what a page does (`reread_rules.rs` `page_act`); the admin's decision never
 *          relabels a house failure. Shapes are ./summary-pot.ts's, the other pot sentences ./summary-pot-words.ts's.
 * Version: 0.1.0 (moved out of ./summary-pot-words.ts, which passed 200 lines; the fix round's wording)
 * Sprint:  49 (lane qw: the pot's builders)
 *
 * [PROP] Every sentence here is this lane's proposal, for Ronaldo's approval before a pot bit goes on.
 */
import { BrotMarketsInstruction as B } from "../idl/generated/programs";
import { bytesToHex } from "../read/bytes";
import { ContestDecision, ContestStage, VoidReason } from "../read/constants";
import { isRefusal } from "../read/errors";
import { potRelabelAllowed, potVoidClass } from "../read/math/pot-void";
import { TEAM_VOID_REASONS } from "./decide-contest";
import type { PotCtx } from "./summary-pot";

type Slots = Record<string, { address: string }>;
type Meta = { address: string };

/** A length in words: whole hours, else seconds. */
const lengthText = (secs: number | undefined, fallback: string) =>
  secs === undefined ? fallback : secs % 3600 === 0 ? `${secs / 3600} hours` : `${secs} seconds`;

/** A void's class by its reason, as the pot's own table names it, and what the class does to the opening fee. */
const classOf = (reason: VoidReason) =>
  potVoidClass(reason) === "HouseFailure"
    ? "a house failure, which returns the opening fee"
    : "an outside cause, which leaves the opening fee with Brot";

/**
 * Why the program refuses a team void or the admin's decision over a pot's stored house failure (`relabel_allowed`:
 * no outside cause over a house failure, `HouseFailureRelabel`), from the pot the screen read; `null` otherwise, and when
 * the pot was not read (the program decides). As a campaign's `relabelProblem` does (I1, Sprint 49's audit).
 */
export function potRelabelProblem(
  type: B,
  d: Record<string, any>,
  pot: string | undefined,
  ctx: PotCtx,
): string | null {
  const reason =
    type === B.TeamPotVoid
      ? d.reason
      : type === B.AdminPotDecide && d.decision === ContestDecision.Void
        ? d.voidReason
        : undefined;
  const stored = pot === undefined ? undefined : ctx.pots?.get(pot);
  if (reason === undefined || stored === undefined || stored.voidReason === VoidReason.None) return null;
  try {
    potRelabelAllowed(stored.voidReason, reason);
    return null;
  } catch (error) {
    if (!isRefusal(error)) throw error;
    return `the program refuses an outside cause over this ${VoidReason[stored.voidReason]}, a house failure (HouseFailureRelabel): its opening fee goes back to whoever opened`;
  }
}

/** The words of a pot's review or contest instruction. */
export function reviewText(type: B, a: Slots, d: Record<string, any>, extra: readonly Meta[], ctx: PotCtx): string {
  const pot = a.pot.address;
  const read = ctx.pots?.get(pot);
  const copied = "the length the pot copied at opening";
  switch (type) {
    case B.TeamPotConfirm:
      return `Confirm the result of pot ${pot} and end its review window; the question is final and the payout is a separate settlement (refused for the team key that opened it)`;
    case B.TeamPotVoid: {
      const base = `Void pot ${pot}, the whole question (${VoidReason[d.reason] ?? `reason byte ${d.reason}`}), note hash ${bytesToHex(d.noteHash)}`;
      return TEAM_VOID_REASONS.includes(d.reason)
        ? `${base}: ${classOf(d.reason)}; only a result the Cake already voided, never one with winners, and never a house failure recorded as an outside cause; every answer is voided together`
        : `${base}, which the program refuses (VoidReasonNotForTeam)`;
    }
    case B.TeamPotOpenContest: {
      const [one, two] = [lengthText(read?.contestStage1Secs, copied), lengthText(read?.contestStage2Secs, copied)];
      if (d.stage === ContestStage.Stage1)
        return `Contest the result of pot ${pot} (stage 1, ${one}): the Cake's records that carry their own time are proven again, a page at a time; a disagreement, a record no later read can prove, or a stage 1 nobody finishes gives the admin stage 2 (${two}) to confirm or void the whole question, never to pick another winner`;
      if (d.stage === ContestStage.Stage2)
        return `Send the contest of pot ${pot} to the admin (stage 2, ${two}): only a contest at stage 1, before stage 1's deadline; the admin confirms or voids the whole question, never picks another winner`;
      return `Contest pot ${pot} with stage byte ${d.stage}, which the program refuses (BadInstructionData): the byte is 1 (open) or 2 (send to the admin)`;
    }
    case B.PotReread: {
      const proofs =
        extra.length === 0
          ? "no proof offered, which sends the question to the admin while a price record remains (a Clock question's one measure needs none: it is read again while its epoch E + 1 lasts)"
          : `the proofs ${extra.map((m) => m.address).join(", ")}, in record order`;
      return `Prove again the next page of the records of pot ${pot}'s Cake ${a.cake.address}, from the pot's cursor, with ${proofs}: the same values keep the stored result; a different value, a record no later read can prove, or a short page while records remain sends the question to the admin; the page that proves the last record ends the question, only from stage 1's deadline on; after the contest lapsed the program refuses a page (PotAlreadyFinal)`;
    }
    default: {
      const note = `note hash ${bytesToHex(d.noteHash)}`;
      if (d.decision === ContestDecision.Confirm)
        return `As the admin, confirm the stored result of contested pot ${pot}${d.voidReason === VoidReason.None ? "" : ` with void reason ${VoidReason[d.voidReason]}, which the program refuses (ConfirmWithVoidReason)`}: it stands as stored; ${note}`;
      const reason = VoidReason[d.voidReason] ?? `reason byte ${d.voidReason}`;
      return TEAM_VOID_REASONS.includes(d.voidReason)
        ? `As the admin, void contested pot ${pot}, the whole question (${reason}): ${classOf(d.voidReason)}; never a house failure recorded as an outside cause (HouseFailureRelabel); ${note}`
        : `As the admin, void contested pot ${pot} (${reason}), which the program refuses (VoidReasonNotForTeam); ${note}`;
    }
  }
}
