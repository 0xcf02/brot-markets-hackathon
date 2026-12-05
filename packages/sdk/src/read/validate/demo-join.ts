/**
 * Purpose: a house demonstration's operators at a join, the one step every join path runs (`demo_operators`, called by
 *          `join_core.rs` for `user_join_campaign`, `sponsor_join_campaign`, `seeder_join_campaign` and `join_with_voucher`):
 *          `OperatorCannotJoin` for an operator of a house campaign of kinds 9 to 18 (`../demo-operators.ts`) or of a kind 19
 *          Cake (`../cake.ts`). Shared by `checkJoin` (./join.ts) and `checkSealedEntry` (./sealed-entry.ts), which the red team
 *          of Sprint 54 found without it (L1). It runs after the join lock and before the pause, as the program does.
 * Version: 0.2.0 (Sprint 55's fix round: the ledger poster is barred at an R3 campaign's joins; 0.1.0)
 * Sprint:  54 (lane qw, fix round; the step itself is Sprint 47's and 54's); 55
 */
import type { Campaign, GlobalConfig } from "../accounts";
import { decodeLedgerRules } from "../accounts-questions";
import { cakeIsDemo, operatorRefused, viewCake } from "../cake";
import { PROGRAM_ID, ReaderKind } from "../constants";
import { houseDemoRefuses, isHouseDemoKind } from "../demo-operators";
import { refuse } from "../errors";
import { ledgerPoster } from "../ledger";
import { QUESTION_CONSTANTS } from "../questions-constants";
import type { FetchedAccount } from "../quote";

/**
 * `OperatorCannotJoin` when `baker` is an operator of the demonstration; `true` when the campaign is a demonstration and no
 * `baker` was given, so the check could not be made (`operatorUnchecked`); `false` otherwise.
 */
export function demoOperators(input: {
  campaign: Campaign;
  config: GlobalConfig;
  metric: FetchedAccount;
  baker?: string;
}): boolean {
  // Sprint 54: a house campaign of kinds 9 to 18 (`readers/demo_operators.rs`), with the keys its opening named.
  if (isHouseDemoKind(input.campaign)) {
    if (input.baker === undefined) return true;
    if (houseDemoRefuses(input.campaign, input.config, input.baker)) refuse("OperatorCannotJoin");
    return false;
  }
  if (input.campaign.kind !== ReaderKind.CakeAnswer) return false;
  const cake = viewCake(input.metric);
  if (input.baker === undefined) return cakeIsDemo(cake);
  if (operatorRefused(input.campaign, cake, input.config, input.baker)) refuse("OperatorCannotJoin");
  return false;
}

/**
 * `join_poster::poster_cannot_join` (the fix round of Sprint 55, decided by Ronaldo 2026-12-03): on an R3 campaign (kind 19 whose Cake carries
 * `CAKE_FLAG_LEDGER`) the key `LedgerRules` names as the poster may not join, at any of the four joins: `OperatorCannotJoin`. It runs right after
 * `demoOperators` and before the pause, as `join_core.rs` does. `ledgerRules` is the account at `["ledger_rules"]` as fetched (the caller ties its
 * address; `null` when it does not exist, which names no poster). Returns `true` when the check could not be made (an R3 campaign with no `baker`
 * or no `ledgerRules` given: the program reads both), `false` otherwise; a campaign that is not R3 reads nothing and is never barred.
 */
export const isR3Campaign = (campaign: Pick<Campaign, "kind">, metric: FetchedAccount): boolean =>
  campaign.kind === ReaderKind.CakeAnswer && (viewCake(metric).flags & QUESTION_CONSTANTS.CAKE_FLAG_LEDGER) !== 0;

/** `isR3Campaign`'s doc is `posterCannotJoin`'s: a kind 19 campaign whose Cake carries the ledger flag. */
export function posterCannotJoin(input: {
  campaign: Campaign;
  metric: FetchedAccount;
  baker?: string;
  ledgerRules?: FetchedAccount | null;
}): boolean {
  if (!isR3Campaign(input.campaign, input.metric)) return false;
  if (input.baker === undefined || input.ledgerRules === undefined) return true;
  // `poster_of`: an account the program does not own (never created) names nobody; one it owns is loaded by the generic checks.
  if (input.ledgerRules === null || input.ledgerRules.owner !== PROGRAM_ID) return false;
  const poster = ledgerPoster(decodeLedgerRules(input.ledgerRules));
  if (poster !== null && poster === input.baker) refuse("OperatorCannotJoin");
  return false;
}
