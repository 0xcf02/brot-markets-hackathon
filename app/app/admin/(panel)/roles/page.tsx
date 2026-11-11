/**
 * Purpose: /admin/roles, the team panel's Roles page (Sprint 33): behind the guard, the credits authority, the house opener and the voucher authority: each its own key. (features/admin/roles/roles-page.tsx)
 * Version: 0.1.0
 * Sprint:  33 (the team panel for v5)
 */
import { RolesPage } from "@/features/admin/roles/roles-page";
import { V5Page } from "@/features/admin/ops/v5-page";

export default function Page() {
  return (
    <V5Page
      id="roles"
      title="Roles"
      line="The credits authority, the house opener and the voucher authority: each its own key."
      needs={[]}
      body={() => <RolesPage />}
    />
  );
}
