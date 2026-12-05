/**
 * Purpose: one pot by its address (Sprint 50): the page of a question with three to eight answers (F4) or ranges (F5). The
 *          server only passes the route's address and the opening a link names (Sprint 51: a closed pot's page); the page
 *          reads the config first and the chain in the browser, and shows nothing but one line while no pot format is on
 *          (features/pot/gate.ts), so the route is never in a link while its formats are off. Its own title, never a campaign's.
 * Version: 0.3.0 (Sprint 52: a shared win's link preview; 0.2.0, Sprint 51: `?opening=`; 0.1.0)
 * Sprint:  50 (lane qw); 51; 52
 */
import type { Metadata } from "next";

import { openingOf } from "@/features/pot/opening";
import { PotRoute } from "@/features/pot/pot-route";
import { potWinMetadata } from "@/features/victory/pot-win-meta";

const USUAL: Metadata = { title: "A question · Brot Markets", robots: { index: false } };

/** A shared win's picture when the link names one (features/victory/pot-win-meta.ts); else the page's usual preview. */
export async function generateMetadata(props: PageProps<"/p/[pot]">): Promise<Metadata> {
  const { pot } = await props.params;
  const win = await potWinMetadata(pot, await props.searchParams);
  return win ? { ...win, robots: { index: false } } : USUAL;
}

export default async function PotPageRoute(props: {
  params: Promise<{ pot: string }>;
  searchParams: Promise<{ opening?: string | string[] }>;
}) {
  const { pot } = await props.params;
  const { opening } = await props.searchParams;
  return <PotRoute address={pot} opening={openingOf(opening)} />;
}
