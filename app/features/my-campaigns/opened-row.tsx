/**
 * Purpose: one campaign the wallet opened, in "My campaigns" (the approved prototype's `.pg-entry.opened` row,
 *          me-creator.js): the kind and the sentence (a link to its page), its state with, while live, the countdown
 *          to the next moment it waits for (row-clock.tsx), and three facts: the entries on each side, where the prize
 *          stands, and the creator's share at the campaign's own rate (an estimate while the pot can move, the exact
 *          amount once final, with "Receive" for a share kept in the vault). Amounts are exact to the lamport. Since
 *          Sprint 43 a graduation row's token under its kind (TokenLabel: icon, ticker, mint).
 * Version: 0.2.2 (Sprint 43: the token's label; 0.2.1, Sprint 34: the campaign's own share rate; 0.2.0, the countdown)
 * Sprint:  the creator's page (after Sprint 19's creation box); 34; 43
 */
"use client";

import Link from "next/link";
import type { ReactNode } from "react";

import { StateChip } from "@/components/ui/state-chip";
import { exactOf } from "@/features/usdc/money";
import { KINDS, KindTile } from "@/features/campaigns/card-parts";
import { kindName } from "@/features/campaigns/readings";
import { ClaimButton } from "@/features/claim/claim-button";
import type { Row } from "@/features/my-entries/model";
import { TokenLabel } from "@/features/tokens/token-label";
import { MC } from "./copy";
import { liveShare, shareReceivedIn } from "./model";
import { RowClock } from "./row-clock";

function entriesText(row: Row): string {
  if (!row.pot) return MC.closedAccount;
  const { yes, no } = row.pot;
  const m = row.money ?? "SOL";
  return yes + no === 0n ? MC.noEntries : MC.sides(exactOf(yes, m), exactOf(no, m), m);
}

function prizeText(row: Row): string {
  const m = row.money ?? "SOL";
  const exactSol = (v: bigint) => exactOf(v, m);
  if (row.team) return MC.prize.team;
  if (!row.pot) return MC.prize.closed;
  const o = row.opener;
  if (!o) return MC.prize.inPot(exactSol(row.pot.prize), m);
  if (o.prizeBack === 0n) return MC.prize.shared;
  return (o.prizeSent ? MC.prize.backSent : MC.prize.back)(exactSol(o.prizeBack), m);
}

function shareText(row: Row): string {
  const m = row.money ?? "SOL";
  const exactSol = (v: bigint) => exactOf(v, m);
  if (row.team) return MC.share.team;
  if (!row.pot) {
    const got = shareReceivedIn(row);
    return got > 0n ? MC.share.closed(exactSol(got), m) : MC.share.closedNone;
  }
  const share = row.opener?.share;
  if (!share) {
    const estimate = liveShare(row);
    return estimate === null ? MC.share.liveEmpty(row.pot.shareBps) : MC.share.live(exactSol(estimate), m);
  }
  if (share.status === "none") return MC.share.none;
  return MC.share[share.status](exactSol(share.amount), m);
}

const Fact = ({ term, children }: { term: string; children: ReactNode }) => (
  <div>
    <dt>{term}</dt>
    <dd className="tabular-nums">{children}</dd>
  </div>
);

export function OpenedRow({ row, onChange }: { row: Row; onChange: () => void }) {
  const kind = row.sentence ? kindName({ kind: row.sentence.kind }) : null;
  const share = row.opener?.share;
  return (
    <li className="pg-entry opened" data-campaign={row.campaign}>
      <div className="pg-what">
        {kind ? <KindTile kind={kind} small /> : null}
        <div>
          {row.id ? <Link href={`/c/${row.id}`}>{row.title}</Link> : <b>{row.title}</b>}
          {kind ? <span>{KINDS[kind].label}</span> : null}
          {row.token ? <TokenLabel token={row.token} className="text-sm" /> : null}
        </div>
      </div>
      <div className="pg-where">
        {row.state === "closedAccount" ? (
          <span className="rounded-full bg-raised px-2 py-0.5 text-[11px] font-semibold">{MC.closedAccount}</span>
        ) : (
          <StateChip state={row.state} />
        )}
        {row.clock ? <RowClock clock={row.clock} /> : null}
      </div>
      <dl className="pg-facts">
        <Fact term={MC.facts.entries}>{entriesText(row)}</Fact>
        <Fact term={MC.facts.prize}>{prizeText(row)}</Fact>
        <Fact term={MC.facts.share}>
          {shareText(row)}
          {share?.status === "reserved" ? (
            <span className="mt-1.5 block">
              <ClaimButton campaign={row.campaign} amount={share.amount} onDone={onChange} />
            </span>
          ) : null}
        </Fact>
      </dl>
    </li>
  );
}
