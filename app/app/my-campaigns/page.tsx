/**
 * Purpose: the campaigns the connected wallet opened at /my-campaigns, with its creator share; for a wallet that opened
 *          none, the invitation to open one. The page reads the chain in the browser (features/my-campaigns).
 * Version: 0.1.0
 * Sprint:  the creator's page (after Sprint 19's creation box)
 */
import { MyCampaigns } from "@/features/my-campaigns/my-campaigns";

export default function Page() {
  return (
    <section className="py-2">
      <MyCampaigns />
    </section>
  );
}
