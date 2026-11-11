/**
 * Purpose: /sponsored (Sprint 34): the showcase of open campaigns with a sponsor's added prize, by bracket. Read in
 *          the browser; the server renders only the shell.
 * Version: 0.1.0
 * Sprint:  34 (the site for v5)
 */
import type { Metadata } from "next";

import { ShowcasePage } from "@/features/showcase/showcase-page";

export const metadata: Metadata = { title: "Sponsored campaigns · Brot Markets" };

export default function Page() {
  return (
    <section className="py-2">
      <ShowcasePage />
    </section>
  );
}
