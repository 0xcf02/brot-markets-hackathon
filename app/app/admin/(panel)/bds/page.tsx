/**
 * Purpose: /admin/bds, the team panel's BDs page (Sprint 33): behind the guard, the BD registry, its monthly links, the statements and each month's band. (features/admin/bds/bds-page.tsx)
 * Version: 0.1.0
 * Sprint:  33 (the team panel for v5)
 */
import { BdsPage } from "@/features/admin/bds/bds-page";
import { bdsSlice } from "@/features/admin/ops/slices";
import { V5Page } from "@/features/admin/ops/v5-page";

export default function Page() {
  return (
    <V5Page
      id="bds"
      title="BDs"
      line="The BD registry, its monthly links, the statements and each month's band."
      needs={["ledger", "statements"]}
      body={(ledger) => <BdsPage {...bdsSlice(ledger)} />}
    />
  );
}
