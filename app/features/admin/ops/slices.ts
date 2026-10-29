/**
 * Purpose: what each v5 page receives from the server (Sprint 33's fix round; the red team's and the privacy review's
 *          M1): the slice of the two private answers it renders, and nothing else, so a page's props (which travel to
 *          the browser) never carry another page's data. The ledger has already cut its overview by the signed-in
 *          wallet's role (services/ledger/src/panel/views.ts): names, contacts, contract references, earnings and
 *          signing files only for a record signer, the vouchers alone for the voucher authority. Pure.
 * Version: 0.1.0
 * Sprint:  33 (the team panel for v5, its fix round)
 */
import type { AdminPanel, LedgerOverview } from "@brot/sdk/schemas";

type L = LedgerOverview | null;
type I = AdminPanel | null;
const ok = (l: L) => (l?.statements.state === "ok" ? l.statements : null);

export const kolsSlice = (l: L, i: I) => ({
  ...{ kols: l?.kols ?? [], now: l?.now ?? 0, levain: ok(l)?.levain ?? null },
  credits: i?.credits ?? [],
});
export const bdsSlice = (l: L) => ({
  ...{ bds: l?.bds ?? [], walletChanges: l?.wallet_changes ?? [] },
  ...{ months: ok(l)?.bd_months ?? [], earned: ok(l)?.earned.bd ?? [] },
});
export const sponsorsSlice = (l: L, i: I) => ({
  ...{ sponsors: l?.sponsors ?? [], prizes: i?.sponsor_prizes ?? [] },
  bdIds: (l?.bds ?? []).filter((b) => b.ended_at === null).map((b) => b.id),
});
export const seedersSlice = (l: L, i: I) => ({ weeks: i?.seeders ?? [], earned: ok(l)?.earned["seeder-rebate"] ?? [] });
export const payoutsSlice = (l: L) => ({
  ...{ payouts: l?.payouts ?? {}, walletChanges: l?.wallet_changes ?? [] },
  role: l?.role ?? "viewer",
});
export const crumbsSlice = (l: L, i: I) => ({ weeks: l?.crumbs_weeks ?? [], vouchers: i?.vouchers ?? null });
export const houseSlice = (_: L, i: I) => ({ house: i?.house ?? [] });
export const balancesSlice = (l: L, i: I) => ({
  ...{ fees: i?.fees ?? null, outflows: l?.outflows ?? {} },
  week: l?.crumbs_weeks[0] ?? null,
});

export type KolsSlice = ReturnType<typeof kolsSlice>;
export type BdsSlice = ReturnType<typeof bdsSlice>;
export type SponsorsSlice = ReturnType<typeof sponsorsSlice>;
export type SeedersSlice = ReturnType<typeof seedersSlice>;
export type PayoutsSlice = ReturnType<typeof payoutsSlice>;
export type CrumbsSlice = ReturnType<typeof crumbsSlice>;
export type HouseSlice = ReturnType<typeof houseSlice>;
export type BalancesSlice = ReturnType<typeof balancesSlice>;
