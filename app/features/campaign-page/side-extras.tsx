/**
 * Purpose: what v5 adds beside a campaign's entry panel (Sprint 34): paying an entry with a voucher, and the creator's
 *          cancel before the first entry. Each shows only when it applies to the connected wallet.
 * Version: 0.1.0
 * Sprint:  34 (the site for v5)
 */
"use client";

import { VoucherEntry } from "@/features/entry/voucher-entry";
import { CancelPanel } from "./cancel-panel";
import type { PageData } from "./load";

export function SideExtras(props: { data: PageData; wallet: string | null; onSent: () => void }) {
  return (
    <>
      <VoucherEntry {...props} />
      <CancelPanel {...props} />
    </>
  );
}
