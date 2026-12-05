/**
 * Purpose: the kinds the creation box opens (`OpenKindName`): every kind the site names but the IslandDAO check-in
 *          mirror, retired in Sprint 44 (QUESTION-FORMATS-SPEC 1.0.2 section 7.10; its opening path left the program,
 *          the SDK and this box), whose campaigns the pages still show under their own name, `checkins`
 *          (../campaign-page/proof.ts), and kinds 9 and 10 (`clock`, `stake-share`, Sprint 46), whose campaigns the
 *          pages show while the box offers neither: their switches are off, and their openings are not this pass's; and
 *          `openKindOf`, the box's name for a kind it prepared.
 * Version: 0.2.0 (Sprint 46: kinds 9 and 10 named by the pages, not offered here)
 * Sprint:  44 (lane qw); 46
 */
import type { ReaderKind } from "@brot/sdk/read";

import { isRenderedQuestionKind } from "../campaign-page/kind-names";
import { kindOf, type KindName } from "../campaign-page/proof";
import type { RenderedQuestionKind } from "../campaign-page/kind-names";

/** Sprint 55: the seven house demonstrations (kinds 11 to 15, 17 and 18) have pages and no opening here: only the house opens them. */
export type OpenKindName = Exclude<KindName, "checkins" | "clock" | "stake-share" | "cake" | RenderedQuestionKind>;

/** The box's name for the kind of an opening it prepared; it prepares no check-in, Clock or stake-share campaign. */
export function openKindOf(kind: ReaderKind): OpenKindName {
  const name = kindOf(kind);
  if (name === "checkins") throw new Error("the creation box opens no check-in campaign: the kind is retired");
  if (name === "clock" || name === "stake-share" || name === "cake" || isRenderedQuestionKind(name))
    throw new Error(`the creation box opens no ${name} campaign`);
  return name;
}
