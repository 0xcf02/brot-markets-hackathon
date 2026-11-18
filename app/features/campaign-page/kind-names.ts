/**
 * Purpose: the site's names for kinds 9 to 19, the devnet build's question expansion (QUESTION-FORMATS-SPEC 1.0.2
 *          section 3.3; Sprint 44): code names only, never shown as words, so `KIND_OF` (./proof.ts) names every
 *          `ReaderKind` and a missing kind fails the typecheck. Each stays hidden while its switch is off:
 *          `shownKind` names one only once its bit is on in `kinds_enabled`, and no page renders one until the sprint
 *          that builds its reader gives it its words (`kindOf` refuses them until then).
 * Version: 0.1.0
 * Sprint:  44 (lane qw)
 */
import { ReaderKind } from "@brot/sdk/read";

export type QuestionKindName =
  | "clock"
  | "stake-share"
  | "damm-fees"
  | "amm-locked-lp"
  | "clmm-fees"
  | "curve-within"
  | "pepper-curve"
  | "kamino-reserve-fees"
  | "kamino-vault-fees"
  | "hub-burns"
  | "cake";

type QuestionKind =
  | ReaderKind.ClockAtLeast
  | ReaderKind.StakeShareAtLeast
  | ReaderKind.DammV2FeesAtLeast
  | ReaderKind.AmmLockedLpAtLeast
  | ReaderKind.ClmmFeesAtLeast
  | ReaderKind.DbcGraduatedWithin
  | ReaderKind.PepperGraduated
  | ReaderKind.KaminoReserveFeesAtLeast
  | ReaderKind.KaminoVaultFeesAtLeast
  | ReaderKind.HubBurnedAtLeast
  | ReaderKind.CakeAnswer;

/** Kinds 9 to 19 by the site's code name (section 3.3's table; 19 reads a Cake). */
export const QUESTION_KIND_OF: Record<QuestionKind, QuestionKindName> = {
  [ReaderKind.ClockAtLeast]: "clock",
  [ReaderKind.StakeShareAtLeast]: "stake-share",
  [ReaderKind.DammV2FeesAtLeast]: "damm-fees",
  [ReaderKind.AmmLockedLpAtLeast]: "amm-locked-lp",
  [ReaderKind.ClmmFeesAtLeast]: "clmm-fees",
  [ReaderKind.DbcGraduatedWithin]: "curve-within",
  [ReaderKind.PepperGraduated]: "pepper-curve",
  [ReaderKind.KaminoReserveFeesAtLeast]: "kamino-reserve-fees",
  [ReaderKind.KaminoVaultFeesAtLeast]: "kamino-vault-fees",
  [ReaderKind.HubBurnedAtLeast]: "hub-burns",
  [ReaderKind.CakeAnswer]: "cake",
};

export const isQuestionKindName = (name: string): name is QuestionKindName =>
  (Object.values(QUESTION_KIND_OF) as string[]).includes(name);

/** A new kind's code name only while its bit is on in `kinds_enabled`; `null` (hidden) while it is off. */
export function shownKind(kind: QuestionKind, kindsEnabled: number): QuestionKindName | null {
  return ((kindsEnabled >>> kind) & 1) === 1 ? QUESTION_KIND_OF[kind] : null;
}
