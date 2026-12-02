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

/**
 * Who the two operator keys of a house demonstration are, by role (`orch/s54-qp-b-interface.txt`, item 4): the people who can move the
 * measured number. A page and a signing review say the ROLE, never a key beside a person's name: a third party's wallet tied to a name and to
 * a suspicion that it can steer the result, with no way to be told (privacy review M1, Sprint 54). The interface names roles for 15, 17 and 18
 * only; any other kind says "a key that could move this number".
 */
export const OPERATOR_ROLES: Readonly<Partial<Record<number, readonly [string, string]>>> = {
  15: ["the curve's creator", "the curve's buyer"],
  17: ["the vault's admin", "the vault's depositor"],
  18: ["the buyback's keeper", "the burn record's authority"],
};
export const OPERATOR_ROLE_FALLBACK = "a key that could move this number";

/** The role of operator `index` (0 or 1) of a house demonstration of `kind`. */
export const operatorRole = (kind: number, index: 0 | 1): string =>
  OPERATOR_ROLES[kind]?.[index] ?? OPERATOR_ROLE_FALLBACK;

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
