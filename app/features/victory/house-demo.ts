/**
 * Purpose: whether a campaign is a house demonstration of kinds 9 to 18, from its `origin` and `kind` alone, for the site's win
 *          surfaces (QUESTION-FORMATS-SPEC 7.9, rule 3: no notice, no "My wins" row, no shared win for a campaign the house
 *          opened). The program's own rule (`demo_kind`, SDK `isHouseDemoKind`) and the services' (`services/indexer/src/demo-kinds.ts`):
 *          a house opening of kind 9 to 18 is one whether or not it names an operator. Kind 19's flag is the Cake's, not this.
 *          Takes the account's numbers (a live campaign) or the read API's names (a closed item), so every surface asks the same way.
 * Version: 0.1.0
 * Sprint:  54 (lane qw, fix round)
 */
import { isHouseDemoKind, Origin, ReaderKind } from "@brot/sdk/read";

type Named = number | string;

const byName = (table: Record<string, unknown>, v: Named): number | null => {
  const n = typeof v === "string" ? table[v] : v;
  return typeof n === "number" ? n : null;
};

/** A house opening of kind 9 to 18. An unknown kind or origin name is not one. */
export function isHouseDemo(c: { kind: Named; origin: Named }): boolean {
  const kind = byName(ReaderKind as unknown as Record<string, unknown>, c.kind);
  const origin = byName(Origin as unknown as Record<string, unknown>, c.origin);
  return kind !== null && origin !== null && isHouseDemoKind({ kind, origin });
}
