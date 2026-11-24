/**
 * Purpose: the catalogue's record, one per question type (Sprint 44's `qw` pass): its number in the census
 *          (knowledge-base/tecnologia/census-questions-real-examples.md, 1 to 124), its class (D, H, M or X,
 *          docs/technical/QUESTION-EXPANSION-INVENTORY.md section 1), whether it opens today, its kind, format, what it
 *          reads (the inventory's codes), its unit, its sentence template, its search words, three example phrases in
 *          English and in Portuguese, and who can move its number when section 3.2 marks the source "Yes".
 * Version: 0.1.0
 * Sprint:  44 (lane qw)
 */
import type { ReaderKind, Unit } from "../../idl/generated/types";
import type { Template, WordList } from "./templates";
import type { Mover } from "./words";

/** D devnet, real; H devnet, house demo; M mainnet only; X in scope but blocked (inventory section 1). */
export type CatalogueStatus = "D" | "H" | "M" | "X";

/** The census's formats (census-question-map.md section 2.2): F1 YES/NO; F2 to F12 the new formats; F13 a set of F1s. */
export type FormatCode = "F1" | "F2" | "F3" | "F4" | "F5" | "F6" | "F7" | "F8" | "F9" | "F10" | "F11" | "F12" | "F13";

export type CatalogueRow = {
  /** The census's number (the inventory's `#`). */
  readonly n: number;
  readonly status: CatalogueStatus;
  /**
   * The devnet build opens it (inventory class D or H: "Build: none", or "reader" once its reader is in the build, as
   * kinds 9 and 10's are since Sprint 46): a static fact of the build, not a switch; the config's `kinds_enabled`
   * decides whether it opens now (`rowsOpenOnDevnet`).
   */
  readonly devnetBuildOpens: boolean;
  /** The kind that opens it, when one does or one is planned (kinds 9 to 19); `null` when none is named. */
  readonly kind: ReaderKind | null;
  readonly format: FormatCode;
  /** The inventory's "Reads" column: K0 to K8, VP, VC, …, S2, R2, R3, or the third party a draft names. */
  readonly reads: readonly string[];
  /** The unit its value is compared in (section 3.1); `null` where no unit of section 3.1 names it. */
  readonly unit: Unit | null;
  readonly template: Template;
  readonly words: WordList;
  /** Three example phrases; the first English one is the inventory's or the census's own, the rest proposals. */
  readonly examples: WordList;
  /** Section 3.2 marks its source "Yes" (moved cheaply), or the founders kept it with the flag: it carries a warning. */
  readonly manipulable: boolean;
  /** Which of section 14's two sentences the warning is, when chosen (`MANIPULABLE_KINDS` for today's kinds). */
  readonly mover: Mover | null;
  /** Why it does not open: the draft (M), the blocker or the founder's word (X). */
  readonly why?: string;
};
