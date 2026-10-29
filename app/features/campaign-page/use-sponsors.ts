/**
 * Purpose: a campaign's added prizes in React (Sprint 34): its `PrizeSponsor` accounts still open (v5-reads.ts), read
 *          when the page opens and again after anything lands (`round`). `null` while reading or when the read failed:
 *          the page then shows no badge and no flag rather than a guess.
 * Version: 0.1.0
 * Sprint:  34 (the site for v5)
 */
import { useEffect, useState } from "react";
import type { Address } from "@solana/kit";
import type { PrizeSponsor } from "@brot/sdk/read";

import { rpc } from "@/lib/rpc";
import { listSponsors } from "./v5-reads";

export function useSponsors(campaign: Address | null, round: number): PrizeSponsor[] | null {
  const [read, setRead] = useState<{ campaign: Address; sponsors: PrizeSponsor[] } | null>(null);
  useEffect(() => {
    if (campaign === null) return;
    let live = true;
    listSponsors(rpc, campaign).then(
      (sponsors) => live && setRead({ campaign, sponsors }),
      () => live && setRead(null),
    );
    return () => {
      live = false;
    };
  }, [campaign, round]);
  return read && read.campaign === campaign ? read.sponsors : null;
}
