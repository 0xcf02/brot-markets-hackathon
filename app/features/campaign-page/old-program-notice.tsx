/**
 * Purpose: on a campaign id the v5 program does not know, whether it ran on Brot's earlier devnet program (Sprint 34;
 *          old-program.ts): if so, a read-only line saying so, with the account on the explorer. Nothing else is read
 *          or offered for it: no entry, no claim, no signature.
 * Version: 0.1.0
 * Sprint:  34 (the site for v5)
 */
"use client";

import { useEffect, useState } from "react";
import type { Address } from "@solana/kit";

import { explorerAddress } from "@/lib/config";
import { rpc } from "@/lib/rpc";
import { OLD } from "./copy-old";
import { oldCampaignAt } from "./old-program";

export function OldProgramNotice({ id }: { id: bigint | null }) {
  const [at, setAt] = useState<Address | null>(null);
  useEffect(() => {
    if (id === null) return;
    let live = true;
    oldCampaignAt(rpc, id).then(
      (found) => live && setAt(found),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [id]);
  if (at === null) return null;
  return (
    <span className="mt-2 block text-sm" data-notice="old-program">
      {OLD.text}{" "}
      <a href={explorerAddress(at)} target="_blank" rel="noreferrer" className="underline">
        {OLD.link}
      </a>
    </span>
  );
}
