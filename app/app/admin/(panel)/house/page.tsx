/**
 * Purpose: /admin/house, the team panel's House campaigns page (Sprint 33): behind the guard, the house opener's schedule, the open house campaigns and their cancel. (features/admin/house/house-page.tsx)
 * Version: 0.1.0
 * Sprint:  33 (the team panel for v5)
 */
import { HousePage } from "@/features/admin/house/house-page";
import { houseSlice } from "@/features/admin/ops/slices";
import { V5Page } from "@/features/admin/ops/v5-page";

export default function Page() {
  return (
    <V5Page
      id="house"
      title="House campaigns"
      line="The house opener's schedule, the open house campaigns and their cancel."
      needs={["indexer"]}
      body={(ledger, indexer) => <HousePage {...houseSlice(ledger, indexer)} />}
    />
  );
}
