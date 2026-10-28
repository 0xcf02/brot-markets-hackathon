/**
 * Purpose: what each panel wallet may see of the ledger's overview (Sprint 33's fix round; the red team's and the
 *          privacy review's M1 and M2): the site's server names the signed-in wallet (`?as=`), and the ledger cuts the
 *          overview by that wallet's role, which only the ledger's own settings decide. A record signer
 *          (LEDGER_RECORD_SIGNERS) sees everything but the vouchers' signing file; the voucher authority
 *          (LEDGER_VOUCHER_AUTHORITY) sees only the vouchers' batches with their signing file and the Crumbs fund's
 *          weeks, never a registry or a private field; any other team wallet sees the registries without names,
 *          contacts, contract references or logos, without what any payout wallet has earned, and without any signing
 *          file. A wallet that is both a signer and the voucher authority is a signer (each key one power: the roles
 *          page refuses it). Pure.
 * Version: 0.1.0
 * Sprint:  33 (the team panel for v5, its fix round)
 */
import type { panelOverview } from "./overview";

export type Role = "signer" | "vouchers" | "viewer";
type Overview = ReturnType<typeof panelOverview> & { statements: unknown };
type Batches = Overview["payouts"][string];

export function roleOf(wallet: string, signers: readonly string[], voucherAuthority: string | null): Role {
  if (signers.includes(wallet)) return "signer";
  return voucherAuthority !== null && wallet === voucherAuthority ? "vouchers" : "viewer";
}

const withoutPlan = (batches: Batches): Batches =>
  batches === null ? null : batches.map(({ plan: _p, plan_sha256: _s, ...rest }) => rest);
const noPrivate = <T extends { private: unknown }>(rows: readonly T[]): T[] =>
  rows.map((r) => ({ ...r, private: null }));

/** The overview `role` may see, with its role named. */
export function viewFor<O extends Overview>(o: O, role: Role) {
  const payouts = Object.fromEntries(
    Object.entries(o.payouts).map(([p, b]) => {
      if (role === "vouchers") return [p, p === "vouchers" ? b : null];
      if (role === "signer") return [p, p === "vouchers" ? withoutPlan(b) : b];
      return [p, withoutPlan(b)];
    }),
  ) as O["payouts"];
  if (role === "signer") return { ...o, role, payouts };
  if (role === "vouchers")
    return {
      ...o,
      ...{ role, payouts, bds: [], sponsors: [], kols: [], wallet_changes: [], outflows: {} },
      statements: { state: "off" as const },
    };
  const s = o.statements as { state: string; earned?: unknown };
  const statements = s.state === "ok" ? { ...s, earned: { bd: [], "sponsor-bd": [], "seeder-rebate": [] } } : s;
  return {
    ...o,
    ...{ role, payouts, bds: noPrivate(o.bds), sponsors: noPrivate(o.sponsors), kols: noPrivate(o.kols) },
    statements,
  };
}
