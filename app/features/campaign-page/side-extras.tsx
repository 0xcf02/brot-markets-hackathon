/**
 * Purpose: what v5 adds beside a campaign's entry panel (Sprint 34): paying an entry with a voucher, and the creator's
 *          cancel before the first entry. Each shows only when it applies to the connected wallet. Since the catalogue's
 *          V2 and P5, a price or pool-average campaign's ladder: the same question at other targets.
 * Version: 0.2.0 (the ladder; 0.1.0, Sprint 34)
 * Sprint:  34 (the site for v5); catalogue V2 and P5
 */
"use client";

import { VoucherEntry } from "@/features/entry/voucher-entry";
import { LadderPanel } from "@/features/ladder/ladder-panel";
import { CancelPanel } from "./cancel-panel";
import type { PageData } from "./load";
import type { Proof } from "./proof";

export function SideExtras(props: { data: PageData; proof: Proof; wallet: string | null; onSent: () => void }) {
  return (
    <>
      <VoucherEntry {...props} />
      <CancelPanel {...props} />
      <LadderPanel data={props.data} proof={props.proof} />
    </>
  );
}
