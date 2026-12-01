/**
 * Purpose: a house demonstration's operators at a join, the one step every join path runs (`demo_operators`, called by
 *          `join_core.rs` for `user_join_campaign`, `sponsor_join_campaign`, `seeder_join_campaign` and `join_with_voucher`):
 *          `OperatorCannotJoin` for an operator of a house campaign of kinds 9 to 18 (`../demo-operators.ts`) or of a kind 19
 *          Cake (`../cake.ts`). Shared by `checkJoin` (./join.ts) and `checkSealedEntry` (./sealed-entry.ts), which the red team
 *          of Sprint 54 found without it (L1). It runs after the join lock and before the pause, as the program does.
 * Version: 0.1.0
 * Sprint:  54 (lane qw, fix round; the step itself is Sprint 47's and 54's)
 */
import type { Campaign, GlobalConfig } from "../accounts";
import { cakeIsDemo, operatorRefused, viewCake } from "../cake";
import { ReaderKind } from "../constants";
import { houseDemoRefuses, isHouseDemoKind } from "../demo-operators";
import { refuse } from "../errors";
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
