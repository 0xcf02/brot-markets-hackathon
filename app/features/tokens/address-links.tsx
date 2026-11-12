/**
 * Purpose: an address as the site writes it beside what it names: shortened to its first and last four characters,
 *          linked to the explorer (the cluster parameter included, `explorerAddress`), and copied whole by its button
 *          (`CopyButton`, named for screen readers by `label`). Moved here from the proof panel's local
 *          `AddressLinks` (Sprint 43 §7.1), so `TokenLabel` and the proof share one.
 * Version: 0.1.0 (moved from campaign-page/proof-panel.tsx)
 * Sprint:  43 (the token beside its ticker); the sixth kind's site (the proof's addresses)
 */
"use client";

import { ArrowUpRight } from "lucide-react";

import { CopyButton } from "@/features/campaign-page/copy-button";
import { shortAddress } from "@/lib/brot";
import { explorerAddress } from "@/lib/config";

export function AddressLinks({ address, label }: { address: string; label: string }) {
  return (
    <span className="inline-flex flex-wrap items-center justify-end gap-x-2 gap-y-1">
      <a
        href={explorerAddress(address)}
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center gap-1 font-mono underline"
        title={address}
      >
        {shortAddress(address)}
        <ArrowUpRight className="size-3" aria-hidden="true" />
      </a>
      <CopyButton text={address} label={label} compact />
    </span>
  );
}
