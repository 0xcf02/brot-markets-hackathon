/**
 * Purpose: the campaign page when no campaign account lives at the id's address (Sprint 12; moved out of
 *          campaign-page.tsx in Sprint 37, lane s37c). Since 2026-11-12 it first asks the indexer's history: a closed
 *          campaign (the newest closed at this id) shows its result, pot, payouts and dates (closed-page.tsx). Without
 *          history, as before: a closed campaign (its address has history on-chain) says it settled and offers the
 *          report, and, since Sprint 37, the connected wallet's USDC still owed in an escrow (closed-escrow.tsx); an id
 *          that names nothing says so, with the old program's read-only notice when it was one of its ids. If the
 *          history could not be read, the page says so rather than "nothing here".
 * Version: 0.2.0 (the closed campaigns' history; 0.1.0, Sprint 37 lane s37c)
 * Sprint:  12 (site: my entries and campaign states); 37 (lane s37c); the closed campaigns' history
 */
"use client";

import { EmptyState } from "@/components/ui/empty-state";
import { ReportCampaign } from "@/features/report/report-campaign";
import type { Unlisted } from "@/features/report/unlisted";
import { ClosedCampaignPage } from "./closed-page";
import { CLOSED } from "./closed-view";
import { ClosedEscrow } from "./closed-escrow";
import { PAGE } from "./copy";
import { OldProgramNotice } from "./old-program-notice";
import { Report } from "./state-panel";
import { useClosedCampaign } from "./use-closed";

export function MissingCampaign(a: {
  closed: boolean;
  idParam: string;
  id: bigint | null;
  wallet: string | null;
  unlisted?: Unlisted | null;
}) {
  const history = useClosedCampaign(a.id, null, true, a.unlisted?.opensAt ?? null);
  // While the history loads, the page shows what it showed before (the notice below), so nothing flashes blank.
  // A closed campaign the team unlisted is shown as an id that names nothing: not even that it closed (2026-11-13).
  // An id the team unlisted says nothing while the history loads either.
  const closed = a.closed && history.status !== "hidden" && !(a.unlisted && history.status === "loading");
  if (history.status === "found") {
    return (
      <ClosedCampaignPage
        item={history.item}
        all={history.all}
        idParam={a.idParam}
        wallet={a.wallet}
        unlisted={a.unlisted ?? null}
      />
    );
  }
  const failed = history.status === "error" ? <p className="mt-2">{CLOSED.historyFailed}</p> : null;
  if (!closed) {
    return (
      <EmptyState title={PAGE.notFound}>
        {PAGE.notFoundText(a.idParam)}
        <OldProgramNotice id={a.id} />
        {failed}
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
        {failed}
      </EmptyState>
      <ClosedEscrow id={a.id} wallet={a.wallet} />
    </div>
  );
}
