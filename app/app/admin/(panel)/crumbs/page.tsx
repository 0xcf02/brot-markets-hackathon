/**
 * Purpose: /admin/crumbs, the team panel's Crumbs and vouchers page (Sprint 33): behind the guard, the weekly Crumbs fund (at most 10% of the week's fees), the voucher batch to load and the expired vouchers to reclaim. (features/admin/crumbs/crumbs-page.tsx)
 * Version: 0.1.0
 * Sprint:  33 (the team panel for v5)
 */
import { CrumbsPage } from "@/features/admin/crumbs/crumbs-page";
import { crumbsSlice } from "@/features/admin/ops/slices";
import { V5Page } from "@/features/admin/ops/v5-page";

export default function Page() {
  return (
    <V5Page
      id="crumbs"
      title="Crumbs and vouchers"
      line="The weekly Crumbs fund (at most 10% of the week's fees), the voucher batch to load and the expired vouchers to reclaim."
      needs={["ledger", "indexer"]}
      body={(ledger, indexer) => <CrumbsPage {...crumbsSlice(ledger, indexer)} />}
    />
  );
}
