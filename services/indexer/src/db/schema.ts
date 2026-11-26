/**
 * Purpose: the indexer's SQLite schema (TP §4, Appendix B, D6 names; Sprint 08) and the version a file must carry
 *          (`PRAGMA user_version`). The projections of the program's events (`events`, `campaigns`, `entries`,
 *          `settlements`, `points`) and the ingest's own place (`signatures`, `checkpoints`) are rebuildable from the
 *          chain; `feed_history` is evidence (A-4). Amounts are lamport strings, times Unix seconds, enums their names.
 *          The v5 tables (sponsor prizes, credits, vouchers, the Crumbs inputs) and the file's program id are in
 *          schema-v5.ts.
 * Version: 0.5.0 (schema 5, Sprint 37: the USDC payouts, escrow releases and voucher loads, schema-usdc.ts, and a
 *          voucher's currency; 0.4.0, schema 4, Sprint 33: what a void or a house cancel returned of Brot's part, `sponsor_brot_returned`,
 *          apart from the pot part; 0.3.0, schema 3: the v5 program, V5-PROGRAM-SPEC 1.0 §3, §6 and §9.5)
 * Sprint:  08 (indexer, API, relay and points); 14 (referral, lane L14R); 31 (indexer v3); 33; 37 (lane s37a)
 *
 * Where it departs from Appendix B's sketch, the chain forced it. A closed campaign's id, and so its address, can carry
 * a new campaign later, so `campaigns` is keyed by (address, opening) and every campaign row keeps its `opening`.
 * `signatures` keeps each listed signature with its place in the chain (`ord`), so a transaction read late, or again
 * for a gap, still sorts where it landed: a slot holds many transactions. `events.raw` keeps the event's own bytes
 * (base58), which the SDK decodes again exactly. `settlements` has no `reserved`: a reserved creator share emits no
 * event (settle_creator_share), so every settlement row is lamports that reached a wallet. `entries.is_first` is the
 * event's `isFirst`: the wallet is the pot's first baker (Q3), on each of its entries.
 *
 * Schema 2 (Sprint 14): the referral tables. Schema 3 (Sprint 31): the v5 program's fields. `events.subject` names the
 * record a campaign-less event belongs to (a `CreditsSet`'s creator, a voucher's address), as `campaign` names a
 * campaign's. `campaigns` gains the opening's v5 terms (origin, tier, currency, schedule, Turbo and sponsor rates,
 * the question) and the totals its events carry (sponsor prizes, seeders, Turbo, vouchers, late joins, the fee's
 * parts, a cancel). `entries` gains each join's flags, Turbo, USD value and price, the flags of who joined (creator,
 * sponsor, house) and whether the join was late; a `VoucherUsed` is an entry too. `settlements` gains the Turbo and the
 * voucher principal sent to the fee vault, and the sponsor's and co-creator's payouts, keyed by role as well.
 * Since Sprint 46's fix round, the skipped events (db/skipped.ts), additive: schema 5 stays. Since Sprint 48, a Cake's
 * creating instruction beside its `CakeCreated` (../cake-content.ts), additive the same way. Since Sprint 50, a pot's
 * creating instruction (../pot-content.ts) and the pots' own tables (../pot-schema.ts), additive too.
 */
import { REBUILDABLE_CAKE_CONTENTS, SCHEMA_CAKE_CONTENTS } from "../cake-content";
import { REBUILDABLE_POT_CONTENTS, SCHEMA_POT_CONTENTS } from "../pot-content";
import { REBUILDABLE_POTS, SCHEMA_POTS } from "../pot-schema";
import { REBUILDABLE_SKIPPED, SCHEMA_SKIPPED } from "./skipped";
import { REBUILDABLE_USDC, SCHEMA_USDC } from "./schema-usdc";
import { SCHEMA_V5 } from "./schema-v5";

export const SCHEMA_VERSION = 5;

/** Lamports or micro-dollars, zero until an event says otherwise. */
const Z = "TEXT NOT NULL DEFAULT '0'";
const N0 = "INTEGER NOT NULL DEFAULT 0";

export const SCHEMA: readonly string[] = [
  `CREATE TABLE signatures (
    signature TEXT PRIMARY KEY, slot INTEGER NOT NULL, ord INTEGER NOT NULL UNIQUE, failed INTEGER NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('pending', 'done', 'skipped')), tries INTEGER NOT NULL DEFAULT 0)`,
  `CREATE INDEX signatures_state ON signatures (state, ord)`,
  `CREATE TABLE events (
    signature TEXT NOT NULL, ix_index INTEGER NOT NULL, inner_index INTEGER NOT NULL,
    slot INTEGER NOT NULL, ord INTEGER NOT NULL, block_time INTEGER, name TEXT NOT NULL,
    campaign TEXT, opening INTEGER, seq INTEGER, subject TEXT, data TEXT NOT NULL, raw TEXT NOT NULL,
    PRIMARY KEY (signature, ix_index, inner_index))`,
  `CREATE INDEX events_chain ON events (slot, ord, ix_index, inner_index)`,
  `CREATE INDEX events_campaign ON events (campaign, slot, ord, ix_index, inner_index)`,
  `CREATE INDEX events_subject ON events (subject, slot, ord, ix_index, inner_index)`,
  `CREATE TABLE campaigns (
    address TEXT NOT NULL, opening INTEGER NOT NULL, id TEXT NOT NULL, kind TEXT NOT NULL, direction TEXT NOT NULL,
    feed_id TEXT NOT NULL, metric_account TEXT NOT NULL, target TEXT NOT NULL, epoch TEXT NOT NULL,
    creator TEXT NOT NULL, creator_is_team INTEGER NOT NULL, creator_share_bps INTEGER NOT NULL,
    template_version INTEGER NOT NULL, fee_bps INTEGER NOT NULL, one_sided_fee_bps INTEGER NOT NULL,
    opening_usd TEXT NOT NULL, opening_paid_lamports TEXT NOT NULL, opening_price TEXT NOT NULL,
    opening_price_exponent INTEGER NOT NULL, prize_lamports TEXT NOT NULL, opening_fee_lamports TEXT NOT NULL,
    status TEXT NOT NULL, outcome TEXT NOT NULL, void_reason TEXT, settle_mode TEXT,
    pool_yes TEXT NOT NULL, pool_no TEXT NOT NULL, entries_open INTEGER NOT NULL,
    opens_at INTEGER NOT NULL, entries_close_at INTEGER NOT NULL, deadline_at INTEGER NOT NULL, review_ends_at INTEGER,
    closed INTEGER NOT NULL, last_seq INTEGER NOT NULL, updated_slot INTEGER NOT NULL, listed INTEGER, rank REAL,
    origin TEXT NOT NULL DEFAULT 'Paid', tier TEXT NOT NULL DEFAULT 'None', currency TEXT NOT NULL DEFAULT 'Sol',
    review_window_secs ${N0}, contest_stage1_secs ${N0}, contest_stage2_secs ${N0},
    turbo_surcharge_bps ${N0}, turbo_fee_bps ${N0}, sponsor_prize_bps ${N0}, seeder_until ${N0},
    credit_used ${N0}, question TEXT NOT NULL DEFAULT '', question_key TEXT NOT NULL DEFAULT '',
    opening_price_publish_time ${N0}, resolved_publish_time INTEGER,
    sponsors_count ${N0}, sponsor_prize_lamports ${Z}, sponsor_brot_lamports ${Z}, sponsor_prize_returned ${Z},
    sponsor_brot_returned ${Z},
    seeder_yes ${Z}, seeder_no ${Z}, turbo_yes ${Z}, turbo_no ${Z}, voucher_yes ${Z}, voucher_no ${Z},
    late_yes ${Z}, late_no ${Z}, turbo_winning TEXT, turbo_losing TEXT, turbo_fee TEXT, turbo_distributable TEXT,
    turbo_paid_out ${Z}, voucher_to_fee ${Z}, fee_collected TEXT, opening_fee_kept TEXT, house_share TEXT,
    turbo_fee_collected TEXT, cancelled ${N0}, credit_burned ${N0}, finalized_sponsor_prize_lamports TEXT,
    PRIMARY KEY (address, opening))`,
  `CREATE INDEX campaigns_id ON campaigns (id)`,
  `CREATE TABLE entries (
    signature TEXT NOT NULL, ix_index INTEGER NOT NULL, inner_index INTEGER NOT NULL,
    campaign TEXT NOT NULL, opening INTEGER NOT NULL, seq INTEGER NOT NULL, baker TEXT NOT NULL, side TEXT NOT NULL,
    amount TEXT NOT NULL, is_first INTEGER NOT NULL, is_creator INTEGER NOT NULL,
    pool_yes_after TEXT NOT NULL, pool_no_after TEXT NOT NULL, slot INTEGER NOT NULL, block_time INTEGER,
    flags ${N0}, turbo_amount ${Z}, usd_micros ${Z}, price_publish_time ${N0},
    is_turbo ${N0}, is_seeder ${N0}, is_voucher ${N0}, price_missing ${N0},
    is_sponsor ${N0}, is_sealed ${N0}, is_house ${N0}, voucher TEXT, late INTEGER,
    PRIMARY KEY (signature, ix_index, inner_index))`,
  `CREATE INDEX entries_baker ON entries (baker)`,
  `CREATE INDEX entries_campaign ON entries (campaign, opening, seq)`,
  `CREATE TABLE settlements (
    signature TEXT NOT NULL, ix_index INTEGER NOT NULL, inner_index INTEGER NOT NULL,
    campaign TEXT NOT NULL, opening INTEGER NOT NULL, seq INTEGER NOT NULL, recipient TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('baker', 'creator', 'co_creator', 'opener', 'sponsor')), paid TEXT NOT NULL,
    mode TEXT, slot INTEGER NOT NULL, block_time INTEGER, turbo_amount ${Z}, voucher_to_fee ${Z},
    PRIMARY KEY (signature, ix_index, inner_index, role))`,
  `CREATE INDEX settlements_recipient ON settlements (recipient)`,
  `CREATE TABLE points (
    wallet TEXT PRIMARY KEY, points INTEGER NOT NULL, entered INTEGER NOT NULL, decided INTEGER NOT NULL,
    updated_slot INTEGER NOT NULL)`,
  `CREATE TABLE checkpoints (source TEXT PRIMARY KEY, last_signature TEXT NOT NULL, last_slot INTEGER NOT NULL)`,
  `CREATE TABLE feed_history (
    feed_account TEXT NOT NULL, publish_time INTEGER NOT NULL, price TEXT NOT NULL, conf TEXT NOT NULL,
    exponent INTEGER NOT NULL, posted_slot INTEGER, PRIMARY KEY (feed_account, publish_time))`,
  `CREATE TABLE referrals (
    referee TEXT PRIMARY KEY, referrer TEXT NOT NULL, linked_at INTEGER NOT NULL, linked_slot INTEGER NOT NULL,
    signature TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('awaiting_entry', 'undecided', 'active', 'late')),
    first_entry_slot INTEGER, first_entry_time INTEGER, window_ends_at INTEGER, entered TEXT NOT NULL,
    rebate_reached_slot INTEGER, rebate_basis TEXT NOT NULL, rebate TEXT NOT NULL, basis TEXT NOT NULL,
    referrer_share TEXT NOT NULL, held INTEGER NOT NULL)`,
  `CREATE INDEX referrals_referrer ON referrals (referrer)`,
  `CREATE TABLE referral_entries (
    referee TEXT NOT NULL, campaign TEXT NOT NULL, opening INTEGER NOT NULL, referrer TEXT NOT NULL,
    first_slot INTEGER NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('open', 'no_fee', 'unsettled', 'payable', 'held')), reason TEXT,
    settle_mode TEXT, entered TEXT NOT NULL, counted TEXT NOT NULL, winning_total TEXT, fee_total TEXT, from_fee TEXT,
    basis TEXT NOT NULL, referrer_share TEXT NOT NULL, rebate_basis TEXT NOT NULL, payable_slot INTEGER,
    PRIMARY KEY (referee, campaign, opening))`,
  `CREATE INDEX referral_entries_referrer ON referral_entries (referrer, state)`,
  `CREATE TABLE tx_positions (signature TEXT PRIMARY KEY, slot INTEGER NOT NULL, position INTEGER NOT NULL)`,
  ...SCHEMA_V5,
  ...SCHEMA_USDC,
  ...SCHEMA_SKIPPED,
  ...SCHEMA_CAKE_CONTENTS,
  ...SCHEMA_POT_CONTENTS,
  ...SCHEMA_POTS,
];

/**
 * The tables a rebuild must reproduce, each with the columns compared and their order. A signature's `tries` is how the
 * reading went, not what the chain says, so it is left out.
 */
export const REBUILDABLE: readonly { table: string; columns: string; order: string }[] = [
  { table: "signatures", columns: "signature, slot, ord, failed, state", order: "ord" },
  { table: "events", columns: "*", order: "signature, ix_index, inner_index" },
  { table: "campaigns", columns: "*", order: "address, opening" },
  { table: "entries", columns: "*", order: "signature, ix_index, inner_index" },
  { table: "settlements", columns: "*", order: "signature, ix_index, inner_index, role" },
  { table: "points", columns: "*", order: "wallet" },
  { table: "checkpoints", columns: "*", order: "source" },
  { table: "referrals", columns: "*", order: "referee" },
  { table: "referral_entries", columns: "*", order: "referee, campaign, opening" },
  { table: "tx_positions", columns: "*", order: "signature" },
  { table: "sponsor_prizes", columns: "*", order: "campaign, opening, sponsor" },
  { table: "credits", columns: "*", order: "creator" },
  { table: "vouchers", columns: "*", order: "voucher, generation" },
  { table: "crumbs_inputs", columns: "*", order: "campaign, opening, baker" },
  { table: "meta", columns: "*", order: "key" },
  ...REBUILDABLE_USDC,
  ...REBUILDABLE_SKIPPED,
  ...REBUILDABLE_CAKE_CONTENTS,
  ...REBUILDABLE_POT_CONTENTS,
  ...REBUILDABLE_POTS,
];
