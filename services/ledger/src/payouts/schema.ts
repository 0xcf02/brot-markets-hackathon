/**
 * Purpose: the schema of a payout ledger (Sprint 31), one file per program (domains.ts), generalized from the referral
 *          ledger (services/indexer/src/referral/ledger.ts): the batches; one row per line prepared or carried and one
 *          per transfer or voucher the chain shows landed (by its signature and instruction, unique), with what the line
 *          is made of and, for a voucher, its nonce; the weekly funding each batch asked of the multisig and each
 *          transfer that brought it (`brot-funding:<program>:<batch>`); and how far the payer's history was scanned.
 *          Statuses: `prepared` (in a signing file, not seen on-chain yet), `carried` (not sent: below the rent-exempt
 *          minimum, or held for a person; owed again next batch), `landed` (seen on-chain at finalized), `cancelled`
 *          (given up before it landed; owed again; a later landing still counts as paid). Version 2 (the fix round):
 *          each batch keeps the digest of its lines the dry run showed, the SHA-256 of its plan file, its NOT_AFTER time,
 *          the slot it was prepared at and the multisig vault its funding must come from; a funding transfer from any
 *          other sender is kept as evidence and never counted (`accepted` 0). And each line and funding has its asset
 *          (decision D, Ronaldo 2026-10-25): `sol` in lamports, or `usdc` in base units for the BD's fixed pay, with the
 *          receiving token account; a batch keeps its USDC mint and total, its funding the USDC asked.
 *          Version 3 (Sprint 33's fix round, before any install): each batch keeps its plan file's text, which the
 *          team panel hands to the batch's signer (its SHA-256 is `plan_sha256`).
 * Version: 0.2.0 (ledger version 3: the plan's text; 0.1.0, version 2)
 * Sprint:  31 (the payout pipeline)
 */

export const PAYOUT_VERSION = 3;

export const PAYOUT_SCHEMA: readonly string[] = [
  `CREATE TABLE batches (
    batch INTEGER PRIMARY KEY, payer TEXT NOT NULL, statement TEXT NOT NULL, as_of_slot TEXT NOT NULL,
    rent_min TEXT NOT NULL, total TEXT NOT NULL, prepared_at INTEGER NOT NULL, lines_digest TEXT NOT NULL,
    plan_sha256 TEXT NOT NULL, not_after INTEGER NOT NULL, prepare_slot TEXT NOT NULL, multisig TEXT NOT NULL,
    usdc_mint TEXT, usdc_total TEXT NOT NULL, plan_text TEXT)`,
  `CREATE TABLE payouts (
    id INTEGER PRIMARY KEY, batch INTEGER NOT NULL, idx INTEGER NOT NULL, wallet TEXT NOT NULL, amount TEXT NOT NULL,
    asset TEXT NOT NULL CHECK (asset IN ('sol', 'usdc')),
    status TEXT NOT NULL CHECK (status IN ('prepared', 'carried', 'landed', 'cancelled')),
    components TEXT, earned TEXT, paid_before TEXT, balance TEXT, rent_min TEXT, nonce TEXT, token_account TEXT,
    signature TEXT, ix INTEGER, slot INTEGER, note TEXT, UNIQUE (signature, ix))`,
  `CREATE INDEX payouts_batch ON payouts (batch, idx)`,
  `CREATE INDEX payouts_wallet ON payouts (wallet, asset, status)`,
  `CREATE TABLE fundings (
    batch INTEGER PRIMARY KEY, payer TEXT NOT NULL, memo TEXT NOT NULL, total TEXT NOT NULL, reserve TEXT NOT NULL,
    balance TEXT NOT NULL, requested TEXT NOT NULL, usdc_total TEXT NOT NULL, usdc_requested TEXT NOT NULL,
    requested_at INTEGER NOT NULL)`,
  `CREATE TABLE funding_landings (
    signature TEXT NOT NULL, ix INTEGER NOT NULL, batch INTEGER NOT NULL, sender TEXT NOT NULL, lamports TEXT NOT NULL,
    asset TEXT NOT NULL CHECK (asset IN ('sol', 'usdc')), slot INTEGER NOT NULL, accepted INTEGER NOT NULL,
    PRIMARY KEY (signature, ix))`,
  `CREATE TABLE scans (
    payer TEXT PRIMARY KEY, last_signature TEXT NOT NULL, last_slot INTEGER NOT NULL,
    first_signature TEXT NOT NULL, first_slot INTEGER NOT NULL)`,
];
