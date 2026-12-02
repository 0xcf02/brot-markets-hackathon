/**
 * Purpose: which openings are a house demonstration by their kind and origin alone (QUESTION-FORMATS-SPEC sections 5.3 and 7.9; Sprint 54, lane qs).
 *          Since Sprint 53 a house campaign of kind 9 to 18 IS a demonstration, whether or not it names an operator key (the program's
 *          `readers/demo_operators.rs`: the house opener, the team, the admin and the campaign's own creator cannot join it), so the
 *          indexer, the ledger and the API read it from the campaign's own `origin`, with no event of a Cake: kind 19's flag stays the
 *          Cake's (cakes.ts). One list of the kinds, in one place, taken from the SDK's enum so a kind added to the range is not forgotten.
 * Version: 0.2.0 (the range from the SDK's constants; 0.1.0)
 * Sprint:  54 (lane qs)
 */
import { QUESTION_CONSTANTS, ReaderKind } from "@brot/sdk/read";

/** Kinds 9 (`ClockAtLeast`) to 18 (`HubBurnedAtLeast`): the range the program calls "kinds 9 to 18", read from the SDK's constants (`HOUSE_DEMO_FIRST_KIND`, `HOUSE_DEMO_LAST_KIND`, a mirror of the program's `demo_operators.rs`). */
export const isDemoKindNumber = (kind: number): boolean =>
  kind >= QUESTION_CONSTANTS.HOUSE_DEMO_FIRST_KIND && kind <= QUESTION_CONSTANTS.HOUSE_DEMO_LAST_KIND;

/** The stored names of kinds 9 to 18, for a query. */
export const DEMO_KIND_NAMES: readonly string[] = Object.entries(ReaderKind as unknown as Record<string, unknown>).flatMap(([name, n]) =>
  typeof n === "number" && isDemoKindNumber(n) ? [name] : [],
);

/** The same by the kind's stored name (`campaigns.kind`); a name the SDK does not know is none. */
export const isDemoKind = (kind: string): boolean => {
  const n = (ReaderKind as unknown as Record<string, unknown>)[kind];
  return typeof n === "number" && isDemoKindNumber(n);
};

/**
 * Whether a campaign of `kind` and `origin` is a house demonstration, for kinds 9 to 18: a house opening is one, any other opening (a wallet's, paid or
 * by credit) never is. `null` when the origin is not known (a caller that did not read it): "maybe", as every other reader of the flag treats it.
 */
export const demoByOrigin = (origin: string | null | undefined): boolean | null => (origin == null ? null : origin === "House");
