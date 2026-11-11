/**
 * Purpose: the accounts an opening creates, as `validateOpenCampaign` checks them (rows 10 and section 5.9): a new
 *          campaign, vault or question marker is absent, or a System-owned account with no data; a marker the
 *          program owns is a duplicate question. Mirrors `checks::create_pda_account` and `question::create_marker`.
 * Version: 0.0.1 (moved out of ./open-campaign.ts, unchanged, when Sprint 37b added the V1 rules)
 * Sprint:  05 (SDK); 24; 37b
 */
import { refuse } from "../errors";
import { PROGRAM_ID, SYSTEM_PROGRAM_ID } from "../constants";
import type { FetchedAccount } from "../quote";

/** An account by its owner and data length, or `null` when it does not exist. */
export type AccountShape = { owner: string; dataLength: number } | null;

/** An account that does not exist, as the program reads one: System-owned, no data. */
export const absent = (address: string): FetchedAccount => ({
  address,
  owner: SYSTEM_PROGRAM_ID,
  data: new Uint8Array(),
});

/** Row 10 for one new account (`checks::create_pda_account`). */
export function requireCreatable(account: AccountShape): void {
  if (account === null) return;
  if (account.owner === PROGRAM_ID) refuse("AlreadyInitialized");
  if (account.owner !== SYSTEM_PROGRAM_ID) refuse("WrongOwner");
  if (account.dataLength !== 0) refuse("AlreadyInitialized");
}

/** Section 5.9 (`question::create_marker`): a marker the program owns is a duplicate, then row 10's rules. */
export function requireNewQuestion(account: AccountShape): void {
  if (account !== null && account.owner === PROGRAM_ID) refuse("DuplicateQuestion");
  requireCreatable(account);
}
