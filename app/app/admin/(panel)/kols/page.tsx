/**
 * Purpose: /admin/kols, the team panel's KOLs page (Sprint 33): behind the guard, the partner KOLs the admins keep on the whitelist, their Levain credits and goals. (features/admin/kols/kols-page.tsx)
 * Version: 0.1.0
 * Sprint:  33 (the team panel for v5)
 */
import { KolsPage } from "@/features/admin/kols/kols-page";
import { kolsSlice } from "@/features/admin/ops/slices";
import { V5Page } from "@/features/admin/ops/v5-page";

export default function Page() {
  return (
    <V5Page
      id="kols"
      title="KOLs"
      line="The partner KOLs the admins keep on the whitelist, their Levain credits and goals."
      needs={["ledger", "indexer", "statements"]}
      body={(ledger, indexer) => <KolsPage {...kolsSlice(ledger, indexer)} />}
    />
  );
}
