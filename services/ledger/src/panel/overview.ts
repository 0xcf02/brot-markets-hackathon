/**
 * Purpose: what the team panel reads from the ledger (Sprint 33), in one answer behind the ledger's token: the BD
 *          registry (each BD's id, name, payout wallets with who entered each and when, referrer, links and end), the
 *          sponsor registry (names, logos, wallets and the BD of each version), the KOL whitelist (panel/kols.ts), the
 *          payout batches of each program (lines by status, what landed, the funding asked and arrived, the latest
 *          batch's public report; the voucher batches in totals only, never a baker's line: a voucher is a Crumbs
 *          redemption, which only its owner sees, spec §9.3), each BD payout wallet changed since the BD program's
 *          last batch (flagged for the next batch's signer [PROP]), the week's outflows (what landed of the batches
 *          prepared in the last 7 days, per program [PROP]) and the closed weeks of the Crumbs fund (totals only).
 *          Names and contacts come from the private fields beside each log (bd/private.ts), served only here. Reads
 *          only.
 * Version: 0.1.0
 * Sprint:  33 (the team panel for v5)
 */
import { privateOf } from "../bd/private";
import { bdRegistryOf } from "../bd/registry";
import { sponsorRegistryOf } from "../bd/sponsors";
import { PROGRAMS, type ProgramName } from "../payouts/programs";
import { publicReport } from "../payouts/report";
import type { Store } from "../store";
import { kolsOf } from "./kols";
import type { Registries } from "./writes";

export type PayoutFiles = Partial<Record<ProgramName, Store>>;
const WEEK = 7 * 86_400;

const nameOf = (store: Store, subject: string) => {
  const p = privateOf(store, subject);
  return p === null
    ? null
    : { name: p.displayName, contact: p.contact ?? null, contract_ref: p.contractRef ?? null, logo: p.logoRef ?? null };
};

function registries(files: Registries) {
  const reg = bdRegistryOf(files.bd);
  const bds = [...reg.bds.values()].map((b) => ({
    ...{ id: b.id, registered_at: b.registeredAt, referred_by: b.referredBy, ended_at: b.endedAt },
    private: nameOf(files.bd, b.id),
    wallets: b.wallets.map((w) => ({ wallet: w.wallet, from: w.from, signer: w.signer })),
    links: reg.links
      .filter((l) => l.bd === b.id)
      .map((l) => ({ creator: l.creator, from: l.from, ended_at: l.endedAt, end_reason: l.endReason })),
  }));
  const sponsors = [...sponsorRegistryOf(files.sponsors)].map(([id, versions]) => ({
    ...{ id, private: nameOf(files.sponsors, id) },
    versions: versions.map((v) => ({ from: v.from, wallets: v.wallets, bd: v.bd, signer: v.signer })),
  }));
  const kols = kolsOf(files.levain).map((k) => ({
    ...{ id: k.id, wallet: k.wallet, added_at: k.addedAt, added_by: k.addedBy, removed_at: k.removedAt },
    ...{ removed_by: k.removedBy, reason: k.reason, private: nameOf(files.levain, k.id) },
  }));
  return { bds, sponsors, kols, reg };
}

type BatchRow = {
  batch: number;
  payer: string;
  prepared_at: number;
  total: string;
  usdc_total: string;
  plan_text: string | null;
  plan_sha256: string;
};
const sumOf = (rows: { amount: string }[]) => rows.reduce((s, r) => s + BigInt(r.amount), 0n).toString();

function batchesOf(name: ProgramName, ledger: Store) {
  const batches = ledger.db
    .query(
      "SELECT batch, payer, prepared_at, total, usdc_total, plan_text, plan_sha256 FROM batches ORDER BY batch DESC LIMIT 12",
    )
    .all() as BatchRow[];
  return batches.map((b) => {
    const rows = ledger.db.query("SELECT status, asset, amount FROM payouts WHERE batch = ?").all(b.batch) as {
      status: string;
      asset: string;
      amount: string;
    }[];
    const by = (status: string, asset: string) => rows.filter((r) => r.status === status && r.asset === asset);
    const funding = ledger.db.query("SELECT requested, usdc_requested FROM fundings WHERE batch = ?").get(b.batch) as {
      requested: string;
      usdc_requested: string;
    } | null;
    const arrived = ledger.db
      .query("SELECT asset, lamports AS amount FROM funding_landings WHERE batch = ? AND accepted = 1")
      .all(b.batch) as { asset: string; amount: string }[];
    return {
      ...{ batch: b.batch, payer: b.payer, prepared_at: b.prepared_at, total: b.total, usdc_total: b.usdc_total },
      lines: Object.fromEntries(
        ["prepared", "carried", "landed", "cancelled"].map((s) => [s, rows.filter((r) => r.status === s).length]),
      ),
      landed_sol: sumOf(by("landed", "sol")),
      landed_usdc: sumOf(by("landed", "usdc")),
      funding_requested: funding?.requested ?? null,
      funding_arrived: sumOf(arrived.filter((a) => a.asset === "sol")),
      // The vouchers' report is totals only by its own rule (payouts/report.ts).
      ...(b === batches[0] && rows.length > 0 ? { report: publicReport(ledger, PROGRAMS[name], b.batch) } : {}),
      // The signing file of the latest batch, for its signer only (panel/views.ts cuts it for anyone else).
      ...(b === batches[0] && b.plan_text !== null ? { plan: b.plan_text, plan_sha256: b.plan_sha256 } : {}),
    };
  });
}

/** The panel's ledger overview at `now` (Unix seconds). */
export function panelOverview(i: { files: Registries; payouts: PayoutFiles; crumbs: Store | null; now: number }) {
  const { bds, sponsors, kols, reg } = registries(i.files);
  const payouts = Object.fromEntries(
    (Object.keys(PROGRAMS) as ProgramName[]).map((p) => [p, i.payouts[p] ? batchesOf(p, i.payouts[p]!) : null]),
  );
  const lastBd = (payouts.bd ?? [])[0]?.prepared_at ?? null;
  const walletChanges = [...reg.bds.values()].flatMap((b) =>
    b.wallets
      .slice(1)
      .filter((w) => lastBd === null || w.from > lastBd)
      .map((w) => ({ bd: b.id, wallet: w.wallet, from: w.from, signer: w.signer })),
  );
  const outflows = Object.fromEntries(
    Object.entries(payouts).map(([p, list]) => {
      const recent = (list ?? []).filter((b) => b.prepared_at >= i.now - WEEK);
      const sol = recent.reduce((s, b) => s + BigInt(b.landed_sol), 0n);
      const usdc = recent.reduce((s, b) => s + BigInt(b.landed_usdc), 0n);
      return [p, { landed_sol: sol.toString(), landed_usdc: usdc.toString(), batches: recent.length }];
    }),
  );
  const weeks =
    i.crumbs === null
      ? []
      : (i.crumbs.db
          .query("SELECT week, fee_base, cap, used, placed, closed_at FROM fund_weeks ORDER BY week DESC LIMIT 12")
          .all() as Record<string, unknown>[]);
  return { now: i.now, bds, sponsors, kols, payouts, wallet_changes: walletChanges, outflows, crumbs_weeks: weeks };
}
