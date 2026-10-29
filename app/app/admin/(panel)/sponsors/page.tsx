/**
 * Purpose: /admin/sponsors, the team panel's Sponsors page (Sprint 33): behind the guard, the sponsor registry (names, logos, the BD who brought each) and the prizes added and settled. (features/admin/sponsors/sponsors-page.tsx)
 * Version: 0.1.0
 * Sprint:  33 (the team panel for v5)
 */
import { SponsorsPage } from "@/features/admin/sponsors/sponsors-page";
import { sponsorsSlice } from "@/features/admin/ops/slices";
import { V5Page } from "@/features/admin/ops/v5-page";

export default function Page() {
  return (
    <V5Page
      id="sponsors"
      title="Sponsors"
      line="The sponsor registry (names, logos, the BD who brought each) and the prizes added and settled."
      needs={["ledger", "indexer"]}
      body={(ledger, indexer) => <SponsorsPage {...sponsorsSlice(ledger, indexer)} />}
    />
  );
}
