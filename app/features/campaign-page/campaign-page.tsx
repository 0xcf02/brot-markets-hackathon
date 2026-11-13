/**
 * Purpose: the campaign page at /c/[id] (Sprint 11; spec 3.5 of Sprint -1): the header, the proof, the pot, the recent
 *          entries, the re-check panel, and the entry panel, or the state card once entries close or when the site takes
 *          none (K-11). Two columns on a wide screen, the panel sticky on the right; under 860 px one column in the
 *          spec's phone order. Everything reads the chain through the SDK; a curve is named by its ticker (curve-names),
 *          and since Sprint 43 the header shows its token: icon, ticker and mint.
 * Version: 0.4.5 (43: a pool-average campaign named by its token, its target per token; 0.4.4, the curve's token; 0.4.3, 36 s36f1: the side column plain once taller than the
 *          window; 0.4.2, 37c: a missing or closed campaign; 0.4.1, 37b: USDC; 0.4.0, 34: added prizes, flags)
 * Sprint:  11 (site: campaign page and entry); 12 (site: my entries and campaign states); 13; 34; 37b; 37c; 43
 */
"use client";

import { useContext, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";

import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { bytesToHex, Direction, ReaderKind } from "@/lib/brot";
import { TOKEN_KINDS, useCurveTokens } from "@/features/campaigns/curve-names";
import type { PoolUnit } from "@/features/campaigns/pool-unit";
import { questionOf, sentenceOf, type SentenceInput } from "@/features/campaigns/sentence";
import type { Prefill } from "@/features/entry/entry-panel";
import { SolBalance } from "@/features/wallet/sol-balance-provider";
import { ReportCampaign } from "@/features/report/report-campaign";
import type { Unlisted } from "@/features/report/unlisted";
import { CampaignEntry } from "@/features/usdc/campaign-entry";
import { ActivityPanel } from "./activity-panel";
import { SideColumn } from "./side-column";
import { SideExtras } from "./side-extras";
import { flagContextOf } from "./flags";
import { MissingCampaign } from "./missing-page";
import { SponsorPanel } from "./sponsor-panel";
import { readyList, useSponsorList } from "./use-list";
import { CampaignHeader } from "./campaign-header";
import { PAGE } from "./copy";
import { campaignIdFrom, type PageData } from "./load";
import { PayoutPanel } from "./payout-panel";
import { PotPanel } from "./pot-panel";
import { proofOf } from "./proof";
import { ProofPanel } from "./proof-panel";
import { RecheckPanel } from "./recheck-panel";
import { StatePanel } from "./state-panel";
import { usePhone } from "./use-phone";
import { useCampaignPage, useEntriesAllowed, useSettle, type PageState } from "./use-campaign-page";
import { noteFor, type VoidNote } from "./void-note";
import { withPoolUnit } from "./pool-data";

const sentenceInput = (data: PageData, accountName: string | null, poolUnit: PoolUnit | null): SentenceInput => ({
  kind: ReaderKind[data.campaign.kind],
  direction: Direction[data.campaign.direction],
  feedIdHex: bytesToHex(data.campaign.feedId),
  target: data.campaign.target.toString(),
  priceExponent: data.campaign.priceExponent,
  metricAccount: data.campaign.metricAccount,
  epoch: data.campaign.epoch.toString(),
  accountName,
  deadlineAt: data.campaign.deadlineAt,
  poolUnit,
});

/** A graduation or pool-average campaign's pool, whose token names it (curve-names.tsx); `null` for the other kinds. */
const curvePoolOf = (state: PageState): string | null =>
  state.status === "ready" && TOKEN_KINDS.includes(ReaderKind[state.data.campaign.kind])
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
  const curves = useCurveTokens(pool ? [pool] : []);
  const curve = pool ? curves.nameOf(pool) : null;
  const token = pool ? curves.tokenOf(pool) : null;
  const unit = pool ? curves.unitOf(pool) : null;
  const sponsorRead = useSponsorList(state.status === "ready" ? state.data.address : null, round);
  const sponsors = readyList(sponsorRead.state);

  if (state.status === "loading") {
    return (
      <div className="grid gap-3" aria-busy="true">
        <Skeleton className="h-28" />
        <Skeleton className="h-64" />
      </div>
    );
  }
  if (state.status === "missing") {
    return <MissingCampaign closed={state.closed} idParam={idParam} id={id} wallet={wallet} unlisted={unlisted} />;
  }
  if (state.status === "error") {
    return <EmptyState title={PAGE.loadFailed}>{PAGE.loadFailedText}</EmptyState>;
  }

  const data = unit ? withPoolUnit(state.data, unit, token?.ticker ?? null) : state.data;
  const proof = proofOf(data.campaign, data.metric, data.chain);
  // The heading asks it ("…$150?"); the entry's sheet states it, as the summary of what is signed.
  const title = sentenceOf(sentenceInput(data, curve, unit));
  // While an entry is under way the panel stays, so its result shows even if entries close meanwhile.
  const taking = (data.view.state === "Open" && allowed === true) || busy;
  const question = questionOf(sentenceInput(data, curve, unit));
  const flags = sponsors
    ? flagContextOf(
        data.campaign,
        data.config,
        sponsors.map((s) => String(s.sponsor)),
      )
    : null;
  const blocks = {
    head: <CampaignHeader key="head" data={data} proof={proof} sentence={question} accountName={curve} token={token} />,
    proof: <ProofPanel key="proof" data={data} proof={proof} />,
    pot: <PotPanel key="pot" data={data} />,
    activity: (
      <ActivityPanel
        key="activity"
        campaign={data.address}
        round={round}
        flags={flags}
        currency={data.campaign.currency}
      />
    ),
    sponsors: (
      <SponsorPanel key="sponsors" data={data} read={sponsorRead} wallet={wallet} question={question} onSent={landed} />
    ),
    cancel: <SideExtras key="cancel" data={data} proof={proof} wallet={wallet} onSent={landed} />,
    recheck: <RecheckPanel key="recheck" data={data} proof={proof} />,
    panel: taking ? (
      <CampaignEntry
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
    mine: <PayoutPanel key="mine" data={data} wallet={wallet} round={round} onChange={landed} question={question} />,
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
      <SideColumn>{[blocks.panel, blocks.cancel, blocks.mine]}</SideColumn>
    </div>
  );
}
