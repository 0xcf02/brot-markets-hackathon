/**
 * Purpose: the anonymous mode at /private (Privacy Week, 2026-10-20): a campaign wallet funded through Cloak, so a
 *          baker or a creator enters and opens campaigns without showing the main wallet (features/private-mode).
 *          The only route that loads Cloak's SDK, and the only one whose CSP lets WebAssembly and Cloak's hosts in.
 * Version: 0.1.0
 * Sprint:  Privacy Week (Superteam Brasil), outside the roadmap
 */
import type { Metadata } from "next";

import { PrivatePage } from "@/features/private-mode/private-page";

export const metadata: Metadata = { title: "Anonymous mode · Brot Markets" };

export default function Page() {
  return (
    <section className="py-2">
      <PrivatePage />
    </section>
  );
}
