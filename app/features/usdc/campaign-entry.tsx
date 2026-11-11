/**
 * Purpose: which entry panel a campaign's page shows (Sprint 37b): a SOL campaign's own (entry-panel.tsx); a USDC
 *          campaign's (usdc-entry-panel.tsx) only while the USDC switch is on; with it off, a line that entries in USDC
 *          are not open here, while the page keeps showing the pot and the payouts in USDC.
 * Version: 0.0.1
 * Sprint:  37b (the site in USDC, switched off)
 */
"use client";

import type { PageData } from "@/features/campaign-page/load";
import type { Proof } from "@/features/campaign-page/proof";
import { EntryPanel, type Prefill } from "@/features/entry/entry-panel";
import { USDC_ENTRY } from "./copy-usdc";
import { entryOffered, isUsdc } from "./switches";
import { UsdcEntryPanel } from "./usdc-entry-panel";

export function CampaignEntry(a: {
  data: PageData;
  proof: Proof;
  sentence: string;
  prefill: Prefill;
  onChange: () => void;
  onBusy?: (busy: boolean) => void;
}) {
  if (!isUsdc(a.data.campaign)) return <EntryPanel {...a} />;
  if (!entryOffered(a.data.campaign, a.data.config)) {
    return (
      <section className="panel" data-testid="usdc-closed">
        <p className="m-0 text-sm">{USDC_ENTRY.closedHere}</p>
      </section>
    );
  }
  return <UsdcEntryPanel data={a.data} sentence={a.sentence} onChange={a.onChange} onBusy={a.onBusy} />;
}
