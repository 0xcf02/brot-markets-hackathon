/**
 * Purpose: the tables of the Crumbs ledger (`crumbs.sqlite`, beside its record log; V5-PROGRAM-SPEC 1.0 §9.3; Sprint
 *          32): each redemption a wallet's owner signed (the exact text and its signature, the nonce the ledger issued
 *          for it, used once, the Crumbs redeemed in thousands), then the week whose fund paid it and the lamports of
 *          its voucher, set once when that week is closed; and each closed week of the fund: the fee base of the week,
 *          its cap (10% of it), what the redemptions placed in it used, the SOL/USD price the vouchers were valued at
 *          and the indexer's slot the close was computed from. Append-only by trigger: a redemption placed in a week
 *          and a closed week never change, and no row is ever deleted; a queued redemption's own fields never change
 *          either. No balance is stored: a wallet's Crumbs are computed from the chain each time (crumbs/accrual.ts).
 * Version: 0.0.1
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 */

export const CRUMBS_SCHEMA: readonly string[] = [
  `CREATE TABLE redemptions (
    id INTEGER PRIMARY KEY, wallet TEXT NOT NULL,
    crumbs INTEGER NOT NULL CHECK (crumbs > 0 AND crumbs % 1000 = 0),
    message TEXT NOT NULL, signature TEXT NOT NULL UNIQUE, nonce TEXT NOT NULL UNIQUE, requested_at INTEGER NOT NULL,
    week TEXT, lamports TEXT, CHECK ((week IS NULL) = (lamports IS NULL)))`,
  `CREATE INDEX redemptions_wallet ON redemptions (wallet, id)`,
  `CREATE INDEX redemptions_week ON redemptions (week, id)`,
  `CREATE TABLE fund_weeks (
    week TEXT PRIMARY KEY, starts_at INTEGER NOT NULL, ends_at INTEGER NOT NULL, fee_base TEXT NOT NULL,
    cap TEXT NOT NULL, used TEXT NOT NULL, price TEXT NOT NULL, exponent INTEGER NOT NULL, price_time INTEGER NOT NULL,
    price_rule TEXT NOT NULL, as_of_slot TEXT NOT NULL, closed_at INTEGER NOT NULL, placed INTEGER NOT NULL)`,
  `CREATE TRIGGER redemptions_placed_once BEFORE UPDATE ON redemptions WHEN OLD.week IS NOT NULL
     BEGIN SELECT RAISE(ABORT, 'a redemption placed in a week never changes'); END`,
  `CREATE TRIGGER redemptions_own_fields BEFORE UPDATE OF id, wallet, crumbs, message, signature, nonce, requested_at
     ON redemptions BEGIN SELECT RAISE(ABORT, 'a redemption''s own fields never change'); END`,
  `CREATE TRIGGER redemptions_kept BEFORE DELETE ON redemptions
     BEGIN SELECT RAISE(ABORT, 'a redemption is never deleted'); END`,
  `CREATE TRIGGER fund_weeks_closed BEFORE UPDATE ON fund_weeks
     BEGIN SELECT RAISE(ABORT, 'a closed week never changes'); END`,
  `CREATE TRIGGER fund_weeks_kept BEFORE DELETE ON fund_weeks
     BEGIN SELECT RAISE(ABORT, 'a closed week is never deleted'); END`,
];
