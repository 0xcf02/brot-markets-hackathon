/**
 * Purpose: what a box shows when its list could not be read after its tries (Sprint 36 fix lane s36f2; list-retry.ts):
 *          a warning that says which list is missing, and "Try again", in place of the box vanishing with no word.
 *          The added prizes, "Pay with a voucher" and /crumbs' vouchers use it.
 * Version: 0.1.0
 * Sprint:  36 (pre-beta verification), fix lane s36f2
 */
"use client";

import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { LISTS } from "./copy-v5";

export function ListFailed({ text, onRetry, testId }: { text: string; onRetry: () => void; testId: string }) {
  return (
    <div className="space-y-2" data-testid={testId}>
      <Notice tone="warn">{text}</Notice>
      <Button variant="secondary" small onClick={onRetry}>
        {LISTS.retry}
      </Button>
    </div>
  );
}
