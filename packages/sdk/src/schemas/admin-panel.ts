/**
 * Purpose: the team panel's two private answers as zod schemas (Sprint 33), read by the site's server for a signed-in
 *          team wallet and never by a browser directly: the indexer's `/internal/v1/admin/panel` (the KOLs' credits,
 *          the added prizes, the vouchers in totals, the house campaigns not closed, Brot's money apart by source and
 *          the seeders' weeks; services/indexer/src/admin/panel.ts) and the ledger's `/internal/v1/panel/overview` (the
 *          BD, sponsor and KOL registries with who entered each change, the payout batches, the changed BD wallets,
 *          the week's outflows, the Crumbs fund's closed weeks in totals, and the statements;
 *          services/ledger/src/panel/overview.ts), cut by the signed-in wallet's role since the fix round. The read API's conventions: amounts as decimal strings, times as
 *          Unix seconds, addresses base58. No answer carries a Crumbs balance or a baker's voucher amount.
 * Version: 0.1.1 (the fix round: the role, the signing file)
 * Sprint:  33 (the team panel for v5)
 */
import { z } from "zod";

const Amount = z.string().regex(/^-?\d+$/, "an amount as a decimal string");
const Address = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/, "a base58 address");
const Time = z.number().int();
const Flag = z.number().int().min(0).max(1);

export const AdminPanelSchema = z.object({
  judged_at: Amount,
  as_of_slot: Amount,
  credits: z.array(
    z.object({
      ...{ creator: Address, loaf: z.number().int(), batch: z.number().int(), bakery: z.number().int() },
      ...{ level: z.number().int(), expires_at: Time, revision: z.number().int(), set_by: Address },
      ...{ rent_payer: Address, grants: z.number().int(), closed: Flag },
    }),
  ),
  sponsor_prizes: z.array(
    z.object({
      ...{ campaign: Address, opening: z.number().int(), sponsor: Address, is_creator: Flag, usd: Amount },
      ...{ paid: Amount, prize_lamports: Amount, brot_lamports: Amount, settled: Flag, prize_returned: Amount },
      brot_returned: Amount,
      added_time: Time.nullable(),
      /** The campaign's currency ("Sol", "Usdc", "unknown"), 2026-11-11; absent from an older indexer: SOL. */
      currency: z.string().optional(),
    }),
  ),
  vouchers: z.object({
    loaded: z.object({ count: z.number().int(), lamports: Amount }),
    spent: z.object({ count: z.number().int(), lamports: Amount }),
    reclaimed: z.object({ count: z.number().int(), lamports: Amount }),
    expired: z.array(z.object({ voucher: Address, loaded_by: Address, expires_at: Time })),
  }),
  house: z.array(
    z.object({
      ...{ address: Address, opening: z.number().int(), id: Amount, kind: z.string(), status: z.string() },
      ...{ creator: Address, deadline_at: Time, entries_open: Flag, question: z.string() },
    }),
  ),
  fees: z.object({
    ...{ fee_collected: Amount, house_share: Amount, sponsor_brot_added: Amount, sponsor_brot_returned: Amount },
    ...{ sponsor_brot_held: Amount, sponsor_brot_kept: Amount, swept: Amount },
    sweeps: z.array(
      z.object({ signature: z.string(), block_time: Time.nullable(), amount: Amount, fee_recipient: Address }),
    ),
  }),
  seeders: z.array(
    z.object({
      week: z.number().int(),
      week_start: Time,
      seeded: Amount,
      joins: z.number().int(),
      wallets: z.number().int(),
    }),
  ),
});
export type AdminPanel = z.infer<typeof AdminPanelSchema>;

const Private = z
  .object({
    name: z.string(),
    contact: z.string().nullable(),
    contract_ref: z.string().nullable(),
    logo: z.string().nullable(),
  })
  .nullable();
const Batch = z.object({
  ...{ batch: z.number().int(), payer: Address, prepared_at: Time, total: Amount, usdc_total: Amount },
  lines: z.record(z.string(), z.number().int()),
  ...{ landed_sol: Amount, landed_usdc: Amount, funding_requested: Amount.nullable(), funding_arrived: Amount },
  report: z.string().optional(),
  /** The latest batch's signing file and its recorded SHA-256, for its signer only (the fix round). */
  plan: z.string().optional(),
  plan_sha256: z.string().optional(),
});
const Earned = z.array(z.object({ wallet: Address, lamports: Amount, usdc: Amount }));

export const LedgerOverviewSchema = z.object({
  /** The signed-in wallet's role, which the ledger decides (services/ledger/src/panel/views.ts; the fix round). */
  role: z.enum(["signer", "vouchers", "viewer"]),
  now: Time,
  bds: z.array(
    z.object({
      ...{ id: z.string(), registered_at: Time, referred_by: z.string().nullable(), ended_at: Time.nullable() },
      private: Private,
      wallets: z.array(z.object({ wallet: Address, from: Time, signer: Address })),
      links: z.array(
        z.object({ creator: Address, from: Time, ended_at: Time.nullable(), end_reason: z.string().nullable() }),
      ),
    }),
  ),
  sponsors: z.array(
    z.object({
      ...{ id: z.string(), private: Private },
      versions: z.array(
        z.object({ from: Time, wallets: z.array(Address), bd: z.string().nullable(), signer: Address }),
      ),
    }),
  ),
  kols: z.array(
    z.object({
      ...{ id: z.string(), wallet: Address, added_at: Time, added_by: Address, removed_at: Time.nullable() },
      ...{ removed_by: Address.nullable(), reason: z.string().nullable(), private: Private },
    }),
  ),
  payouts: z.record(z.string(), z.array(Batch).nullable()),
  wallet_changes: z.array(z.object({ bd: z.string(), wallet: Address, from: Time, signer: Address })),
  outflows: z.record(z.string(), z.object({ landed_sol: Amount, landed_usdc: Amount, batches: z.number().int() })),
  crumbs_weeks: z.array(
    z.object({
      week: z.string(),
      fee_base: Amount,
      cap: Amount,
      used: Amount,
      placed: z.number().int(),
      closed_at: Time,
    }),
  ),
  statements: z.union([
    z.object({ state: z.enum(["off", "not_ready"]) }),
    z.object({
      state: z.literal("ok"),
      ...{ as_of_slot: Amount, chain_time: Time, bd_held: z.number().int() },
      bd_months: z.array(
        z.object({
          ...{ bd: z.string(), month: z.string(), volume_usd_micros: Amount, band: z.string(), closed: z.boolean() },
          ...{ fixed_pay_usdc: Amount, held: z.string().nullable() },
        }),
      ),
      earned: z.object({ bd: Earned, "sponsor-bd": Earned, "seeder-rebate": Earned }),
      levain: z.object({
        packages: z.array(
          z.object({
            ...{ creator: Address, level: z.number().int(), loaf: z.number().int(), batch: z.number().int() },
            ...{ bakery: z.number().int(), expires_at: Amount, expected_revision: z.number().int() },
            ...{ volume_usd_micros: Amount, wallets: z.number().int() },
          }),
        ),
        progress: z.array(
          z.object({
            ...{ creator: Address, level: z.number().int(), volume_usd_micros: Amount, wallets: z.number().int() },
            ...{ reached: z.number().int().nullable(), held: z.string().nullable() },
          }),
        ),
      }),
    }),
  ]),
});
export type LedgerOverview = z.infer<typeof LedgerOverviewSchema>;
