/**
 * Purpose: the campaign page at /c/[id] (Sprint 11; spec 3.5 of Sprint -1): the header, the proof, the pot, the recent
 *          entries, the re-check panel, and the entry panel, or the state card once entries close or when the site takes
 *          none (K-11). Two columns on a wide screen, the panel sticky on the right; under 860 px one column in the
 *          spec's phone order, so the reading order follows what is seen. Everything reads the chain through the SDK.
 *          A graduation campaign's title and header name its curve by its token's ticker (curve-names.tsx).
 * Version: 0.4.0 (Sprint 34: the added prizes, the flags, the cancel, a voucher, an old program's id; 0.3.3, the curve)
 * Sprint:  11 (site: campaign page and entry); 12 (site: my entries and campaign states); 13; 34
 */
"use client";

import { useContext, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";

import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { bytesToHex, Direction, ReaderKind } from "@/lib/brot";
import { useCurveNames } from "@/features/campaigns/curve-names";
import { questionOf, sentenceOf, type SentenceInput } from "@/features/campaigns/sentence";
import { EntryPanel, type Prefill } from "@/features/entry/entry-panel";
import { SolBalance } from "@/features/wallet/sol-balance-provider";
import { ReportCampaign } from "@/features/report/report-campaign";
import type { Unlisted } from "@/features/report/unlisted";
import { ActivityPanel } from "./activity-panel";
import { SideExtras } from "./side-extras";
import { flagContextOf } from "./flags";
import { OldProgramNotice } from "./old-program-notice";
import { SponsorPanel } from "./sponsor-panel";
import { useSponsors } from "./use-sponsors";
import { CampaignHeader } from "./campaign-header";
import { PAGE } from "./copy";
import { campaignIdFrom, type PageData } from "./load";
import { PayoutPanel } from "./payout-panel";
import { PotPanel } from "./pot-panel";
import { proofOf } from "./proof";
import { ProofPanel } from "./proof-panel";
import { RecheckPanel } from "./recheck-panel";
import { Report, StatePanel } from "./state-panel";
import { usePhone } from "./use-phone";
import { useCampaignPage, useEntriesAllowed, useSettle, type PageState } from "./use-campaign-page";
import { noteFor, type VoidNote } from "./void-note";

const sentenceInput = (data: PageData, accountName: string | null): SentenceInput => ({
  kind: ReaderKind[data.campaign.kind],
  direction: Direction[data.campaign.direction],
  feedIdHex: bytesToHex(data.campaign.feedId),
  target: data.campaign.target.toString(),
  priceExponent: data.campaign.priceExponent,
  metricAccount: data.campaign.metricAccount,
  epoch: data.campaign.epoch.toString(),
  accountName,
});

/** A graduation campaign's pool, whose token's ticker names the curve (curve-names.tsx); `null` for the other kinds. */
const curvePoolOf = (state: PageState): string | null =>
  state.status === "ready" && state.data.campaign.kind === ReaderKind.DbcGraduated
    ? state.data.campaign.metricAccount
    : null;

export function CampaignPage({
  idParam,
  prefill,
  notes,
  unlisted,
}: {
  idParam: string;
  prefill: Prefill;
  notes: VoidNote[];
  unlisted: Unlisted | null;
}) {
  const id = campaignIdFrom(idParam);
  const { publicKey } = useWallet();
  const wallet = publicKey?.toBase58() ?? null;
  const { state, reload } = useCampaignPage(id, wallet);
  const allowed = useEntriesAllowed();
  const phone = usePhone();
  const [busy, setBusy] = useState(false);
  // After a landing the split, the pot, the entries and the wallet's balance show it at once (Ronaldo, 2026-10-11).
  const { round, landed } = useSettle(reload, useContext(SolBalance).refresh);
  const pool = curvePoolOf(state);
  const nameOf = useCurveNames(pool ? [pool] : []);
  const curve = pool ? nameOf(pool) : null;
  const sponsors = useSponsors(state.status === "ready" ? state.data.address : null, round);

  if (state.status === "loading") {
    return (
      <div className="grid gap-3" aria-busy="true">
        <Skeleton className="h-28" />
        <Skeleton className="h-64" />
      </div>
    );
  }
  if (state.status === "missing") {
    return state.closed ? (
      <EmptyState
        title={PAGE.closedAccount}
        action={
          <>
            <Report />
            <ReportCampaign id={idParam} unlisted={null} />
          </>
        }
      >
        {PAGE.closedAccountText}
      </EmptyState>
    ) : (
      <EmptyState title={PAGE.notFound}>
        {PAGE.notFoundText(idParam)}
        <OldProgramNotice id={id} />
      </EmptyState>
    );
  }
  if (state.status === "error") {
    return <EmptyState title={PAGE.loadFailed}>{PAGE.loadFailedText}</EmptyState>;
  }

  const { data } = state;
  const proof = proofOf(data.campaign, data.metric, data.chain);
  // The heading asks it ("…$150?"); the entry's sheet states it, as the summary of what is signed.
  const title = sentenceOf(sentenceInput(data, curve));
  // While an entry is under way the panel stays, so its result shows even if entries close meanwhile.
  const taking = (data.view.state === "Open" && allowed === true) || busy;
  const question = questionOf(sentenceInput(data, curve));
  const flags = sponsors ? flagContextOf(data.campaign, data.config, sponsors.map((s) => String(s.sponsor))) : null;
  const blocks = {
    head: <CampaignHeader key="head" data={data} proof={proof} sentence={question} accountName={curve} />,
    proof: <ProofPanel key="proof" data={data} proof={proof} />,
    pot: <PotPanel key="pot" data={data} />,
    activity: <ActivityPanel key="activity" campaign={data.address} round={round} flags={flags} />,
    sponsors: (
      <SponsorPanel
        key="sponsors"
        data={data}
        sponsors={sponsors}
        wallet={wallet}
        question={question}
        onSent={landed}
      />
    ),
    cancel: <SideExtras key="cancel" data={data} wallet={wallet} onSent={landed} />,
    recheck: <RecheckPanel key="recheck" data={data} proof={proof} />,
    panel: taking ? (
      <EntryPanel
        key="panel"
        data={data}
        proof={proof}
        sentence={title}
        prefill={prefill}
        onChange={landed}
        onBusy={setBusy}
      />
    ) : (
      <StatePanel
        key="panel"
        data={data}
        proof={proof}
        entriesTaken={allowed !== false}
        note={noteFor(data.campaign, data.address, notes)}
      />
    ),
    mine: <PayoutPanel key="mine" data={data} wallet={wallet} round={round} onChange={landed} />,
    report: (
      <ReportCampaign
        key="report"
        id={data.campaign.id.toString()}
        unlisted={unlisted && unlisted.opensAt === data.campaign.opensAt.toString() ? unlisted : null}
      />
    ),
  };
  const stale = state.failed ? <p className="m-0 text-xs text-warn">{PAGE.loadFailedText}</p> : null;
  if (phone) {
    return (
      <div className="cp-main">
        {stale}
        {[
          blocks.head,
          blocks.pot,
          blocks.sponsors,
          blocks.panel,
          blocks.cancel,
          blocks.mine,
          blocks.proof,
          blocks.activity,
          blocks.recheck,
          blocks.report,
        ]}
      </div>
    );
  }
  return (
    <div className="cp-cols">
      <div className="cp-main">
        {stale}
        {[blocks.head, blocks.proof, blocks.pot, blocks.sponsors, blocks.activity, blocks.recheck, blocks.report]}
      </div>
      <div className="cp-side">{[blocks.panel, blocks.cancel, blocks.mine]}</div>
    </div>
  );
}
