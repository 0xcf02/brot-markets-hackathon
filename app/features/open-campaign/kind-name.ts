/**
 * Purpose: the kinds the creation box opens (`OpenKindName`): every kind the site names but the IslandDAO check-in
 *          mirror, retired in Sprint 44 (QUESTION-FORMATS-SPEC 1.0.2 section 7.10; its opening path left the program,
 *          the SDK and this box), whose campaigns the pages still show under their own name, `checkins`
 *          (../campaign-page/proof.ts).
 * Version: 0.1.0
 * Sprint:  44 (lane qw)
 */
import type { KindName } from "../campaign-page/proof";

export type OpenKindName = Exclude<KindName, "checkins">;
