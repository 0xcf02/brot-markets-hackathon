/**
 * Purpose: which row of content/powers.md's powers table says who may call each instruction file of brot-markets
 *          (powers.test.ts walks every folder against it): a power's row, or null for a helper or a wallet's own entry,
 *          which is no power over the program (the table's "Move or take a baker's entry" row says nobody else moves
 *          it). Since the security hardening of 2026-11-17 the page describes v5, so every instruction the v5 program
 *          runs has its row and none waits as a stub.
 * Version: 0.1.0 (moved out of powers.test.ts and mapped to v5's table)
 * Sprint:  13 (site: ranking, notices and copy); security hardening, 2026-11-17
 */

const KEYS = "Change the team keys, the roles, the fee recipient or the admin";
const PARAMS = "Change the creation parameters";
const ANYONE = "Resolve, settle and pay";

const helpers = (folder: string, files: string[]) => files.map((f) => [`${folder}/${f}`, null] as const);

export const ROW: Record<string, string | null> = {
  ...Object.fromEntries(
    ["accept_admin", "transfer_admin", "set_team", "set_fee_recipient", "set_roles"].map((f) => [`admin/${f}`, KEYS]),
  ),
  ...Object.fromEntries(
    [
      "set_creation_params",
      "set_tiers",
      "set_schedule",
      "set_limits",
      "set_switches",
      "set_kind_params",
      "set_usdc",
    ].map((f) => [`admin/${f}`, PARAMS]),
  ),
  "admin/pause_entries": "Pause new entries and openings",
  "admin/resume_entries": "Resume after a pause",
  "admin/initialize_config": "Replace the program", // once, by the upgrade authority, at deploy
  "admin/shared": null,
  "campaigns/open_campaign": "Open a campaign, paying",
  "campaigns/open_with_credit": "Open a campaign with a credit",
  "campaigns/house_open_campaign": "Open a house campaign without paying",
  "campaigns/creator_cancel_campaign": "Cancel a campaign before its first entry",
  "credits/credits_set": "Grant a partner's opening credits",
  "credits/credits_close": "Grant a partner's opening credits",
  "vouchers/voucher_load": "Load an entry voucher",
  "vouchers/voucher_reclaim": ANYONE,
  "prizes/sponsor_add_prize": "Add a prize to a campaign",
  "prizes/settle_sponsor_prize": ANYONE,
  "resolution/resolve_campaign": ANYONE,
  "resolution/reread_campaign": ANYONE,
  "resolution/team_confirm_result": "Confirm a result in review",
  "resolution/team_void_campaign": "Record the cause of an automatic void",
  "resolution/team_open_contest": "Open a contest",
  "resolution/admin_decide_contest": "Decide a contest at its second stage",
  ...Object.fromEntries(
    ["tally_late_joins", "finalize_campaign", "settle_entry", "settle_creator_share", "settle_prize", "collect_fee"]
      .concat(["close_campaign", "settle_sealed_fee", "escrow_release"])
      .map((f) => [`settlement/${f}`, ANYONE]),
  ),
  "settlement/sweep_fees": "Move Brot's fees",
  "pool_window/track_pool_window": ANYONE,
  "pool_window/close_pool_window": ANYONE,
  "fornada/fornada_create": "Create a bundle of campaigns",
  "fornada/fornada_settle": ANYONE,
  "fornada/fornada_settle_ticket": ANYONE,
  "fornada/fornada_close": ANYONE,
  // A wallet's own entry, ticket or referral link.
  "entries/join_campaign": null,
  "entries/sponsor_join_campaign": null,
  "entries/seeder_join_campaign": null,
  "entries/join_with_voucher": null,
  "fornada/fornada_buy_ticket": null,
  "referral/link_referrer": null,
  // Helpers: no instruction of their own.
  ...Object.fromEntries([
    ...helpers("resolution", [
      "team_shared",
      "void_reason",
      "window",
      "contest_decision",
      "contest_reread",
      "contest_rules",
    ]),
    ...helpers("settlement", ["bookkeeping", "close_question", "payout_cap", "entry_books", "rules", "snapshot"]),
    ...helpers("settlement", ["voucher_split", "turbo", "turbo_books", "late_sums", "sealed_tokens", "reserve"]),
    ...helpers("settlement", ["sweep_tokens", "share_parts", "entry_read", "close_tokens"]),
    ...helpers("entries", ["entry_account", "join_core", "join_lock", "join_record", "join_rules", "join_slots"]),
    ...helpers("entries", ["join_tally", "sealed_charge", "sealed_fee_account", "join_price", "join_effects"]),
    ...helpers("entries", ["join_tokens", "join_books"]),
    ...helpers("prizes", ["prize_account", "rules", "add_read"]),
    ...helpers("fornada", ["legs", "shared", "rollover", "stakes"]),
    ...helpers("vouchers", ["voucher_tokens"]),
    ...helpers("referral", ["rules"]),
    ...helpers("pool_window", ["window_state"]),
  ]),
};

/** A stub refused until its lane: none since v5 runs every instruction. A new stub goes here until its row exists. */
export const PENDING: string[] = [];
