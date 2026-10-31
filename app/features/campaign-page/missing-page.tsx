/**
 * Purpose: the campaign page when no campaign account lives at the id's address (Sprint 12; moved out of
 *          campaign-page.tsx in Sprint 37, lane s37c): a closed campaign (its address has history) says it settled and
 *          offers the report, and, since Sprint 37, the connected wallet's USDC still owed in an escrow (closed-escrow.tsx);
 *          an id that names nothing says so, with the old program's read-only notice when it was one of its ids.
 * Version: 0.1.0
 * Sprint:  12 (site: my entries and campaign states); 37 (lane s37c)
 */
"use client";

import { EmptyState } from "@/components/ui/empty-state";
import { ReportCampaign } from "@/features/report/report-campaign";
import { ClosedEscrow } from "./closed-escrow";
import { PAGE } from "./copy";
import { OldProgramNotice } from "./old-program-notice";
import { Report } from "./state-panel";

export function MissingCampaign(a: { closed: boolean; idParam: string; id: bigint | null; wallet: string | null }) {
  if (!a.closed) {
    return (
      <EmptyState title={PAGE.notFound}>
        {PAGE.notFoundText(a.idParam)}
        <OldProgramNotice id={a.id} />
      </EmptyState>
    );
  }
  return (
    <div className="grid gap-3">
      <EmptyState
        title={PAGE.closedAccount}
        action={
          <>
            <Report />
            <ReportCampaign id={a.idParam} unlisted={null} />
          </>
        }
      >
        {PAGE.closedAccountText}
      </EmptyState>
      <ClosedEscrow id={a.id} wallet={a.wallet} />
    </div>
  );
}
