/**
 * Purpose: /crumbs (Sprint 34): a wallet's Crumbs, shown only to its owner after a signed message, and its entry
 *          vouchers. Read in the browser; the server renders only the shell.
 * Version: 0.1.0
 * Sprint:  34 (the site for v5)
 */
import type { Metadata } from "next";

import { CrumbsPage } from "@/features/crumbs/crumbs-page";

export const metadata: Metadata = { title: "Crumbs · Brot Markets", robots: { index: false } };

export default function Page() {
  return (
    <section className="py-2">
      <CrumbsPage />
    </section>
  );
}
