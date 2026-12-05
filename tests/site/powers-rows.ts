/**
 * Purpose: which row of content/powers.md's powers table says who may call each instruction file of brot-markets
 *          (powers.test.ts walks every folder against it): a power's row, or null for a helper or a wallet's own entry,
 *          which is no power over the program (the table's "Move or take a baker's entry" row says nobody else moves
 *          it). Since the security hardening of 2026-11-17 the page describes v5, so every instruction the v5 program
 *          runs has its row and none waits as a stub.
 * Version: 0.3.0 (Sprint 56: the two R3 rows; 0.2.0, the question expansion's helpers and stubs joined, from powers.test.ts's Sprint 44 to 51 lists;
 *          0.1.0, moved out of powers.test.ts and mapped to v5's table)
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
  // Sprint 52 (the typed guess): its helpers, no instruction of their own.
  "cakes/pot_guess": null,
  "pots/guess_pass": null,
  "pots/guess_settle": null,
  "pots/join_guess": null,
  "pots/shape_guess": null,
  "pots/tally_gate": null,
  // Sprint 54 (the Cake's subjects on fee counters): helpers, no instruction of their own.
  "cakes/counters": null,
  "cakes/counters_birth": null,
  "cakes/pot_counters": null,
  "cakes/record_counters": null,
  "pots/shape_counters": null,
  "pots/opening_vault": null,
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
    ...helpers("entries", ["join_tokens", "join_books", "join_poster"]),
    ...helpers("prizes", ["prize_account", "rules", "add_read"]),
    ...helpers("fornada", ["legs", "shared", "rollover", "stakes"]),
    ...helpers("vouchers", ["voucher_tokens"]),
    ...helpers("referral", ["rules"]),
    ...helpers("pool_window", ["window_state"]),
    // The question expansion (Sprints 44 to 51): the formats section's event and the helpers of the Cake and the pot.
    ...helpers("admin", ["formats_event"]),
    ...helpers("cakes", ["arguments", "content", "create_write", "fields", "outcome", "record_sources", "shape"]),
    ...helpers("cakes", ["subjects", "record_clock", "record_stamp", "pot_stamp", "pot_half", "pot_outcome", "book"]),
    ...helpers("cakes", ["record_touch", "record_new", "record_live", "pot_race", "pot_when", "pot_new", "pot_count"]),
    ...helpers("pots", ["arguments", "content", "finality", "join_accounts", "join_core", "join_effects"]),
    ...helpers("pots", ["join_limits", "join_slots", "opening", "opening_parts", "opening_rules", "opening_write"]),
    ...helpers("pots", ["opening_event", "reread_rules", "opening_level", "entry_pay", "finalize_rules"]),
    ...helpers("pots", ["prize_books", "settle_books", "settle_common", "settle_pay", "settle_route", "tally_join"]),
    ...helpers("pots", ["tally_sums", "shape", "entry_bounds", "entry_turbo_bounds", "pot_cap", "shape_stamps"]),
    ...helpers("pots", ["shape_values", "shape_new", "opening_new", "join_race", "reread_race", "opening_clock"]),
    // Sprint 52: the guess's modules, helpers of `pot_join`, `pot_open`, `cake_resolve`, `pot_tally`, `pot_guess_recount`, `pot_finalize`.
    ...helpers("cakes", ["pot_guess"]),
    // Sprint 55: R3's helpers (`ledger_post`, `admin_set_ledger` and the Cake's creation, record and resolution; the two instructions have
    // their rows below since Sprint 56, the Cake's four stay PENDING until the site names the formats and who may call them: R3 is switched off).
    ...helpers("admin", ["ledger_poster"]),
    ...helpers("cakes", ["ledger_birth", "ledger_excluded", "ledger_outcome", "ledger_post_rules", "ledger_route"]),
    ...helpers("cakes", ["ledger_shape", "record_ledger"]),
    ...helpers("pots", ["guess_pass", "guess_count", "guess_settle", "join_guess", "shape_guess", "tally_gate"]),
    // Sprint 53, part B: the operator keys a house demonstration's opening carries, a helper of `house_open_campaign`.
    ...helpers("campaigns", ["house_operators"]),
  ]),
  // Sprint 56: R3's two instructions, built in Sprint 55 (the ledger poster and its rules, the poster's count), each with a row of its own.
  "admin/set_ledger": "Name the ledger poster and its rules",
  "cakes/ledger_post": "Post a ledger count",
  // Sprint 44: the formats section's setter, the admin's alone, for questions opened after (filed as Sprint 23's
  // section setters are: the admin, future openings only, bounds in code; the page names its two money powers).
  "admin/set_formats": PARAMS,
};

/**
 * A stub refused until its lane. None for the v5 program; the question expansion's stubs (QUESTION-FORMATS-SPEC
 * section 5.1) stay here until their sprints, and the powers table names them when the site shows the new formats.
 */
export const PENDING: string[] = [
  "cakes/cake_create",
  "cakes/cake_record",
  "cakes/cake_release",
  "cakes/cake_resolve",
  "pots/admin_pot_decide",
  "pots/house_pot_open",
  "pots/pot_add_prize",
  "pots/pot_close",
  "pots/pot_collect_fee",
  "pots/pot_creator_cancel",
  "pots/pot_finalize",
  "pots/pot_guess_recount",
  "pots/pot_join",
  "pots/pot_open",
  "pots/pot_reread",
  "pots/pot_settle_creator_share",
  "pots/pot_settle_entry",
  "pots/pot_settle_prize",
  "pots/pot_settle_sponsor_prize",
  "pots/pot_tally",
  "pots/pot_voucher_join",
  "pots/team_pot_confirm",
  "pots/team_pot_open_contest",
  "pots/team_pot_void",
];
