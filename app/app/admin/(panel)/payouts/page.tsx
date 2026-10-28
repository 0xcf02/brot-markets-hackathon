/**
 * Purpose: /admin/payouts, the team panel's Payouts page (Sprint 33): behind the guard, the weekly batches of each program, their funding, landing and public report. (features/admin/payouts/payouts-page.tsx)
 * Version: 0.1.0
 * Sprint:  33 (the team panel for v5)
 */
import { PayoutsPage } from "@/features/admin/payouts/payouts-page";
import { payoutsSlice } from "@/features/admin/ops/slices";
import { V5Page } from "@/features/admin/ops/v5-page";

export default function Page() {
  return (
    <V5Page
      id="payouts"
      title="Payouts"
      line="The weekly batches of each program, their funding, landing and public report."
      needs={["ledger"]}
      body={(ledger) => <PayoutsPage {...payoutsSlice(ledger)} />}
    />
  );
}
