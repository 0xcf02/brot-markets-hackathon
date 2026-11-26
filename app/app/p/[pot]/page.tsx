/**
 * Purpose: one pot by its address (Sprint 50): the page of a question with three to eight answers (F4) or ranges (F5). The
 *          server only passes the route's address; the page reads the config first and the chain in the browser, and shows
 *          nothing but one line while no pot format is on (features/pot/gate.ts), so the route is never in a link while its
 *          formats are off. Its own title, never a campaign's.
 * Version: 0.1.0
 * Sprint:  50 (lane qw)
 */
import type { Metadata } from "next";

import { PotRoute } from "@/features/pot/pot-route";

export const metadata: Metadata = { title: "A question · Brot Markets", robots: { index: false } };

export default async function PotPageRoute(props: { params: Promise<{ pot: string }> }) {
  const { pot } = await props.params;
  return <PotRoute address={pot} />;
}
