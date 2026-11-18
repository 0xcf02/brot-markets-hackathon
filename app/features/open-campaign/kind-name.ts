/**
 * Purpose: the kinds the creation box opens (`OpenKindName`): every kind the site names but the IslandDAO check-in
 *          mirror, retired in Sprint 44 (QUESTION-FORMATS-SPEC 1.0.2 section 7.10; its opening path left the program,
 *          the SDK and this box), whose campaigns the pages still show under their own name, `checkins`
 *          (../campaign-page/proof.ts); and `openKindOf`, the box's name for a kind it prepared.
 * Version: 0.1.0
 * Sprint:  44 (lane qw)
 */
import type { ReaderKind } from "@brot/sdk/read";

import { kindOf, type KindName } from "../campaign-page/proof";

export type OpenKindName = Exclude<KindName, "checkins">;

/** The box's name for the kind of an opening it prepared; it prepares no check-in campaign (kind 6, retired). */
export function openKindOf(kind: ReaderKind): OpenKindName {
  const name = kindOf(kind);
  if (name === "checkins") throw new Error("the creation box opens no check-in campaign: the kind is retired");
  return name;
}
