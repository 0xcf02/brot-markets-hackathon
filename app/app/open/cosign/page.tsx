/**
 * Purpose: /open/cosign (Sprint 37b, path B): the page a co-creator opens from the project's link to read and sign a
 *          co-created opening. The server renders only the shell: the opening is in the link's fragment, which the
 *          browser keeps to itself, and the page reads it there. Not indexed. Empty while the CO_CREATORS switch is off.
 * Version: 0.0.1
 * Sprint:  37b (the co-creator opening, switched off)
 */
import type { Metadata } from "next";

import { CosignPage } from "@/features/co-creator/cosign-page";

export const metadata: Metadata = { title: "Sign as co-creator · Brot Markets", robots: { index: false } };

export default function Page() {
  return (
    <section className="py-2">
      <CosignPage />
    </section>
  );
}
