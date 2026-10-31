/**
 * Purpose: the indexer's v5 tables (V5-PROGRAM-SPEC 1.0 §3.5, §5.2, §5.5, §5.8, §9.3; Sprint 31), all rebuildable from
 *          the chain: one row per added prize (`SponsorPrizeAdded`, then its `SponsorPrizeSettled`), each creator's
 *          Levain credits as the last `CreditsSet` or `CreditsClosed` left them, each voucher from its load to its
 *          spend or reclaim (one generation per `VoucherLoaded`: a closed voucher's address can be loaded again), and
 *          the Crumbs inputs: per baker and opening of a Split pot, the on-time losing amount it
 *          paid itself and its USD value as the program recorded it (`usd_micros`), with the joins whose price was
 *          missing (PRICE_MISSING) counted apart for the price ledger to value. And `meta`: the program id the file
 *          was built from, so a file of another program is refused (the v5 program has a new id, a fresh file).
 *          Since schema 4 (Sprint 33), a prize's settlement is split by its add's parts: `prize_returned` is the pot
 *          part returned, `brot_returned` Brot's part, which only a void or a house campaign's cancel returns (§5.5).
 *          Since schema 5 (Sprint 37), a voucher's currency and mint, from the token transfer of its load.
 * Version: 0.0.3 (Sprint 37: a voucher's currency; 0.0.2, Sprint 33: `brot_returned`)
 * Sprint:  31 (indexer v3); 33; 37 (lane s37a)
 *
 * No Crumbs balance lives here: the inputs are public chain facts (each join's amount and USD value are in its event);
 * the balance, the redemptions and the price ledger's values are the ledger service's (services/ledger), which shows a
 * balance to its owner only. Nothing here decides money (K-05).
 */

const Z = "TEXT NOT NULL DEFAULT '0'";

export const SCHEMA_V5: readonly string[] = [
  `CREATE TABLE sponsor_prizes (
    campaign TEXT NOT NULL, opening INTEGER NOT NULL, sponsor TEXT NOT NULL, is_creator INTEGER NOT NULL,
    usd TEXT NOT NULL, paid TEXT NOT NULL, prize_lamports TEXT NOT NULL, brot_lamports TEXT NOT NULL,
    price TEXT NOT NULL, exponent INTEGER NOT NULL, publish_time INTEGER NOT NULL,
    added_slot INTEGER NOT NULL, added_time INTEGER, signature TEXT NOT NULL,
    settled INTEGER NOT NULL, prize_returned ${Z}, brot_returned ${Z}, rent_returned ${Z}, settled_slot INTEGER,
    PRIMARY KEY (campaign, opening, sponsor))`,
  `CREATE INDEX sponsor_prizes_sponsor ON sponsor_prizes (sponsor)`,
  `CREATE TABLE credits (
    creator TEXT PRIMARY KEY, loaf INTEGER NOT NULL, batch INTEGER NOT NULL, bakery INTEGER NOT NULL,
    level INTEGER NOT NULL, expires_at INTEGER NOT NULL, revision INTEGER NOT NULL, set_by TEXT NOT NULL,
    rent_payer TEXT NOT NULL, grants INTEGER NOT NULL, updated_slot INTEGER NOT NULL, closed INTEGER NOT NULL,
    rent_returned ${Z})`,
  `CREATE TABLE vouchers (
    voucher TEXT NOT NULL, generation INTEGER NOT NULL, baker TEXT NOT NULL, loaded_by TEXT NOT NULL,
    lamports TEXT NOT NULL, nonce TEXT NOT NULL, expires_at INTEGER NOT NULL, loaded_slot INTEGER, loaded_time INTEGER,
    state TEXT NOT NULL CHECK (state IN ('loaded', 'spent', 'reclaimed')),
    campaign TEXT, opening INTEGER, spent_slot INTEGER, reclaimed_slot INTEGER, rent_returned ${Z},
    currency TEXT NOT NULL DEFAULT 'Sol', mint TEXT,
    PRIMARY KEY (voucher, generation))`,
  `CREATE INDEX vouchers_baker ON vouchers (baker, state)`,
  `CREATE TABLE crumbs_inputs (
    campaign TEXT NOT NULL, opening INTEGER NOT NULL, baker TEXT NOT NULL, losing_side TEXT NOT NULL,
    losing_lamports TEXT NOT NULL, usd_micros TEXT NOT NULL, missing_joins INTEGER NOT NULL,
    missing_lamports TEXT NOT NULL, excluded_lamports TEXT NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('counted', 'held')), reason TEXT, finalized_slot INTEGER NOT NULL,
    PRIMARY KEY (campaign, opening, baker))`,
  `CREATE INDEX crumbs_inputs_baker ON crumbs_inputs (baker)`,
  `CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
];
