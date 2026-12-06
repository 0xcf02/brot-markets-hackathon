/**
 * Purpose: rule 3 at a join, the SDK's mirror of `checks::role_keys_cannot_join` (programs/brot-markets/src/checks/role_keys.rs; Sprint 57
 *          [FD 2026-11-25; the keys FD 2026-12-05]): the signer of a join or a ticket purchase is none of the config's role keys. The
 *          admin, the pending admin (when one is named), every team key in use, the credits authority, the house opener and the voucher
 *          authority are refused, each with its own error (`AdminCannotJoin` 6403, `PendingAdminCannotJoin` 6404, `TeamKeyCannotJoin` 6405,
 *          `CreditsAuthorityCannotJoin` 6406, `HouseOpenerCannotJoin` 6407, `VoucherAuthorityCannotJoin` 6408). Not the fee recipient. Shared by
 *          `checkJoin` (./join.ts), `checkSealedEntry` (./sealed-entry.ts) and `checkPotJoin` (./pot-join.ts); the seeder's, the voucher's and the
 *          Fornada's paths have no preview here, and the program refuses them at its own call.
 * Version: 0.1.0
 * Sprint:  57 (lane qp)
 *
 * A zero role (the System Program's address) names nobody. The order is the program's: admin, pending admin, team key, credits authority,
 * house opener, voucher authority. In `checkJoin` and `checkSealedEntry` it runs after the demonstration's and R3's operator rules and
 * before the pause, as `join_core.rs` does; in `checkPotJoin`, after the house pot's rule and the guess grid's, before the pause.
 */
import type { GlobalConfig } from "../accounts";
import { isTeamKey } from "../accounts";
import { SYSTEM_PROGRAM_ID } from "../constants";
import { refuse } from "../errors";

/** Refuses (`AdminCannotJoin` and its five siblings) when `baker` is a role key of `config`; returns otherwise. */
export function roleKeysCannotJoin(config: GlobalConfig, baker: string): void {
  const named = (key: string) => key !== SYSTEM_PROGRAM_ID && key === baker;
  if (named(config.admin)) refuse("AdminCannotJoin");
  if (named(config.pendingAdmin)) refuse("PendingAdminCannotJoin");
  if (isTeamKey(config, baker)) refuse("TeamKeyCannotJoin");
  if (named(config.roles.creditsAuthority)) refuse("CreditsAuthorityCannotJoin");
  if (named(config.roles.houseOpener)) refuse("HouseOpenerCannotJoin");
  if (named(config.roles.voucherAuthority)) refuse("VoucherAuthorityCannotJoin");
}
