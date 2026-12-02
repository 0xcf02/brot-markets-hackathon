/**
 * Purpose: a house demonstration's operator keys at a join (QUESTION-FORMATS-SPEC 1.0.6 section 7.9, rule 4), for the kinds 9 to
 *          18 the house opened: the two keys `house_open_campaign` copied into the campaign's reserve (bytes 1 to 64 of it, offsets
 *          766 to 829) and `operators_cannot_join`, which refuses the house opener, the campaign's own opener, the admin, every team
 *          key and those two keys (`OperatorCannotJoin`). Mirrors programs/brot-markets/src/readers/demo_operators.rs and
 *          state/campaign/question_reserve.rs. Kind 19's rule is the Cake's (./cake.ts `operatorRefused`).
 * Version: 0.1.0
 * Sprint:  54 (lane qw; the program's rule was built in Sprint 53)
 *
 * A house campaign of kinds 9 to 18 is a demonstration whether or not it names an operator. Any other campaign passes: a wallet
 * keeps both sides. A zero key names nobody.
 */
import { getAddressDecoder, type Address } from "@solana/kit";

import { isTeamKey, type Campaign, type GlobalConfig } from "./accounts";
import { Origin, SYSTEM_PROGRAM_ID } from "./constants";
import { QUESTION_CONSTANTS as C } from "./questions-constants";

/** Where the keys lie inside the campaign's 259-byte reserve (byte 0 is `price_failure_house`). */
const FIRST = 1;
const LAST = 65;

/** The two operator keys a house campaign names, zero (the System Program's address) for none. */
export function houseOperators(campaign: Pick<Campaign, "reserved">): [Address, Address] {
  const bytes = Uint8Array.from(campaign.reserved.slice(FIRST, LAST));
  const decoder = getAddressDecoder();
  return [decoder.decode(bytes.slice(0, 32)), decoder.decode(bytes.slice(32, 64))];
}

/** The campaign is a house demonstration of kinds 9 to 18 (`demo_kind` and origin `House` of `operators_cannot_join`). */
export const isHouseDemoKind = (campaign: Pick<Campaign, "kind" | "origin">): boolean =>
  campaign.kind >= C.HOUSE_DEMO_FIRST_KIND &&
  campaign.kind <= C.HOUSE_DEMO_LAST_KIND &&
  campaign.origin === Origin.House;

/** `operators_cannot_join` for kinds 9 to 18: whether `baker` is one the house demonstration refuses. */
export function houseDemoRefuses(
  campaign: Pick<Campaign, "kind" | "origin" | "creator" | "reserved">,
  config: Pick<GlobalConfig, "roles" | "admin" | "team" | "teamLen">,
  baker: string,
): boolean {
  if (!isHouseDemoKind(campaign)) return false;
  const named = (key: string) => key !== SYSTEM_PROGRAM_ID && key === baker;
  return (
    named(config.roles.houseOpener) ||
    named(campaign.creator) ||
    named(config.admin) ||
    isTeamKey(config as GlobalConfig, baker) ||
    houseOperators(campaign).some(named)
  );
}
