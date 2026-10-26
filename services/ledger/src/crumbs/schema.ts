/**
 * Purpose: the tables of the Crumbs ledger (`crumbs.sqlite`, beside its record log; V5-PROGRAM-SPEC 1.0 §9.3; Sprint
 *          32): each redemption a wallet's owner signed (the exact text and its signature, the nonce it carries, used
 *          once, the Crumbs redeemed in thousands); each placement of a redemption's 1,000-Crumb units in a closed week,
 *          with the lamports its vouchers are worth at that week's price (the review: a redemption larger than a week's
 *          cap is placed unit by unit over several weeks, so it never stalls the queue behind it); and each closed week
 *          of the fund: the fee base of the week, its cap (10% of it), what its placements used, the SOL/USD price the
 *          vouchers were valued at, the indexer's slot the close was computed from and the fees left out of its base,
 *          each with its reason (`left_out`, JSON: campaigns, never a wallet). Append-only by trigger: no
 *          placement or closed week ever changes, no row is ever deleted, and a redemption's own fields never change; a
 *          redemption's placements never add up past its Crumbs (the second review). No balance is stored: a wallet's
 *          Crumbs are computed from the chain each time (crumbs/accrual.ts).
 * Version: 0.2.0 (the second review: placements within their redemption; 0.1.0, placements by unit)
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 */

export const CRUMBS_SCHEMA: readonly string[] = [
  `CREATE TABLE redemptions (
    id INTEGER PRIMARY KEY, wallet TEXT NOT NULL,
    crumbs INTEGER NOT NULL CHECK (crumbs > 0 AND crumbs % 1000 = 0),
    message TEXT NOT NULL, signature TEXT NOT NULL UNIQUE, nonce TEXT NOT NULL UNIQUE, requested_at INTEGER NOT NULL)`,
  `CREATE INDEX redemptions_wallet ON redemptions (wallet, id)`,
  `CREATE TABLE placements (
    redemption INTEGER NOT NULL REFERENCES redemptions (id), week TEXT NOT NULL,
    crumbs INTEGER NOT NULL CHECK (crumbs > 0 AND crumbs % 1000 = 0), lamports TEXT NOT NULL,
    PRIMARY KEY (redemption, week))`,
  `CREATE INDEX placements_week ON placements (week, redemption)`,
  `CREATE TABLE fund_weeks (
    week TEXT PRIMARY KEY, starts_at INTEGER NOT NULL, ends_at INTEGER NOT NULL, fee_base TEXT NOT NULL,
    cap TEXT NOT NULL, used TEXT NOT NULL, price TEXT NOT NULL, exponent INTEGER NOT NULL, price_time INTEGER NOT NULL,
    price_rule TEXT NOT NULL, as_of_slot TEXT NOT NULL, closed_at INTEGER NOT NULL, placed INTEGER NOT NULL,
    left_out TEXT NOT NULL)`,
  `CREATE TRIGGER redemptions_unchanged BEFORE UPDATE ON redemptions
     BEGIN SELECT RAISE(ABORT, 'a redemption never changes'); END`,
  `CREATE TRIGGER redemptions_kept BEFORE DELETE ON redemptions
     BEGIN SELECT RAISE(ABORT, 'a redemption is never deleted'); END`,
  `CREATE TRIGGER placements_unchanged BEFORE UPDATE ON placements
     BEGIN SELECT RAISE(ABORT, 'a placement never changes'); END`,
  `CREATE TRIGGER placements_kept BEFORE DELETE ON placements
     BEGIN SELECT RAISE(ABORT, 'a placement is never deleted'); END`,
  `CREATE TRIGGER placements_within_redemption BEFORE INSERT ON placements
     WHEN coalesce((SELECT sum(crumbs) FROM placements WHERE redemption = NEW.redemption), 0) + NEW.crumbs
       > (SELECT crumbs FROM redemptions WHERE id = NEW.redemption)
     BEGIN SELECT RAISE(ABORT, 'a redemption is never placed beyond its Crumbs'); END`,
  `CREATE TRIGGER fund_weeks_closed BEFORE UPDATE ON fund_weeks
     BEGIN SELECT RAISE(ABORT, 'a closed week never changes'); END`,
  `CREATE TRIGGER fund_weeks_kept BEFORE DELETE ON fund_weeks
     BEGIN SELECT RAISE(ABORT, 'a closed week is never deleted'); END`,
];
