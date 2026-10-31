/**
 * Purpose: the indexer's USDC tables (schema 5, Sprint 37 lane s37a; V5-PROGRAM-SPEC 1.0.10 §5.13, §6), all rebuildable
 *          from the chain (token-moves.ts reads them from each transaction): `token_payouts`, one row per USDC payout
 *          part, keyed as its event plus the role, with where it went (the recipient's ATA, its escrow, or held back as
 *          reserved) and the token account; `escrow_releases`, one per `EscrowReleased`; `voucher_tokens`, a voucher
 *          loaded in USDC (its mint and units). What an escrow still owes is a query over the first two
 *          (api/escrows.ts): the units moved into it since its last release. Amounts are token units (6 decimals for
 *          USDC), never lamports. SOL transactions write none of these rows. Since the fix round a payout held back keeps
 *          one `reserved` row per (source, recipient, role), the latest, gone once that payout lands (ingest-write.ts),
 *          so a reserve called again and again does not grow the list; a voucher load is keyed by its voucher too.
 * Version: 0.2.0 (Sprint 37's fix round)
 * Sprint:  37 (lane s37a)
 */
export const SCHEMA_USDC: readonly string[] = [
  `CREATE TABLE token_payouts (
    signature TEXT NOT NULL, ix_index INTEGER NOT NULL, inner_index INTEGER NOT NULL, role TEXT NOT NULL,
    source TEXT NOT NULL, recipient TEXT NOT NULL, mint TEXT, amount TEXT NOT NULL,
    destination TEXT NOT NULL CHECK (destination IN ('ata', 'escrow', 'reserved')), token_account TEXT,
    slot INTEGER NOT NULL, ord INTEGER NOT NULL, block_time INTEGER,
    PRIMARY KEY (signature, ix_index, inner_index, role))`,
  `CREATE INDEX token_payouts_source ON token_payouts (source)`,
  `CREATE INDEX token_payouts_recipient ON token_payouts (recipient)`,
  `CREATE INDEX token_payouts_escrow ON token_payouts (token_account) WHERE destination = 'escrow'`,
  `CREATE TABLE escrow_releases (
    signature TEXT NOT NULL, ix_index INTEGER NOT NULL, inner_index INTEGER NOT NULL, escrow TEXT NOT NULL,
    source TEXT NOT NULL, recipient TEXT NOT NULL, mint TEXT NOT NULL, token_account TEXT NOT NULL, amount TEXT NOT NULL,
    rent_returned TEXT NOT NULL, slot INTEGER NOT NULL, ord INTEGER NOT NULL, block_time INTEGER,
    PRIMARY KEY (signature, ix_index, inner_index))`,
  `CREATE INDEX escrow_releases_escrow ON escrow_releases (escrow)`,
  `CREATE INDEX escrow_releases_recipient ON escrow_releases (recipient)`,
  `CREATE TABLE voucher_tokens (
    signature TEXT NOT NULL, ix_index INTEGER NOT NULL, voucher TEXT NOT NULL, mint TEXT NOT NULL,
    amount TEXT NOT NULL, slot INTEGER NOT NULL, PRIMARY KEY (signature, ix_index, voucher))`,
];

/** The USDC tables a rebuild must reproduce (schema.ts's `REBUILDABLE`). */
export const REBUILDABLE_USDC = [
  { table: "token_payouts", columns: "*", order: "signature, ix_index, inner_index, role" },
  { table: "escrow_releases", columns: "*", order: "signature, ix_index, inner_index" },
  { table: "voucher_tokens", columns: "*", order: "signature, ix_index, voucher" },
] as const;
