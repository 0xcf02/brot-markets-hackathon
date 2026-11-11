/**
 * Purpose: /admin/switches, the team panel's Switches page (Sprint 33): behind the guard, the kinds and features the program has on or off, each changed through a proposal. (features/admin/switches/switches-page.tsx)
 * Version: 0.1.0
 * Sprint:  33 (the team panel for v5)
 */
import { SwitchesPage } from "@/features/admin/switches/switches-page";
import { V5Page } from "@/features/admin/ops/v5-page";

export default function Page() {
  return (
    <V5Page
      id="switches"
      title="Switches"
      line="The kinds and features the program has on or off, each changed through a proposal."
      needs={[]}
      body={() => <SwitchesPage />}
    />
  );
}
