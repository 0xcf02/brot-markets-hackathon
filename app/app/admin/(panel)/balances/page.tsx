/**
 * Purpose: /admin/balances, the team panel's Brot's balances page (Sprint 33): behind the guard, the fee vault and its sweeps, the house share and Brot's part of added prizes apart, and the week's outflows. (features/admin/balances/balances-page.tsx)
 * Version: 0.1.0
 * Sprint:  33 (the team panel for v5)
 */
import { BalancesPage } from "@/features/admin/balances/balances-page";
import { balancesSlice } from "@/features/admin/ops/slices";
import { V5Page } from "@/features/admin/ops/v5-page";

export default function Page() {
  return (
    <V5Page
      id="balances"
      title="Brot's balances"
      line="The fee vault and its sweeps, the house share and Brot's part of added prizes apart, and the week's outflows."
      needs={["ledger", "indexer"]}
      body={(ledger, indexer) => <BalancesPage {...balancesSlice(ledger, indexer)} />}
    />
  );
}
