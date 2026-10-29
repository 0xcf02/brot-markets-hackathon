/**
 * Purpose: /admin/seeders, the team panel's Seeders page (Sprint 33): behind the guard, the seeders' weekly volume and the 0.05% rebate each wallet has earned. (features/admin/seeders/seeders-page.tsx)
 * Version: 0.1.0
 * Sprint:  33 (the team panel for v5)
 */
import { SeedersPage } from "@/features/admin/seeders/seeders-page";
import { seedersSlice } from "@/features/admin/ops/slices";
import { V5Page } from "@/features/admin/ops/v5-page";

export default function Page() {
  return (
    <V5Page
      id="seeders"
      title="Seeders"
      line="The seeders' weekly volume and the 0.05% rebate each wallet has earned."
      needs={["indexer", "statements"]}
      body={(ledger, indexer) => <SeedersPage {...seedersSlice(ledger, indexer)} />}
    />
  );
}
