/**
 * Purpose: the connected wallet's own lines on the campaign page (Sprint 12): "Your entry" with its sides and what it
 *          returns, as an estimate while the pot or the result can move, "Waiting for payout" with the exact amount
 *          once final, or "Received" from its `EntrySettled` event once the program closed the Entry; and, for the
 *          wallet that opened the campaign, its creator share (with "Receive" only when the share is reserved below
 *          the rent minimum, the one claim on the site) and the prize returned. Amounts are the SDK's mirror of the
 *          program; nothing here computes money. On a paid win, the way into the Victory Screen (features/victory).
 * Version: 0.3.0 (the Victory Screen: the settlement read with the joins; 0.2.1, Sprint 37b: the campaign's currency)
 * Sprint:  12 (site: my entries and campaign states)
 */
"use client";

import { useEffect, useMemo, useState } from "react";
import { Receipt } from "lucide-react";

import { rentExemptMinimum, tx } from "@/lib/brot";
import { rpc } from "@/lib/rpc";
import { ClaimButton } from "@/features/claim/claim-button";
import { exactOf, figure, moneyOf, type Money } from "@/features/usdc/money";
import { UsdcOwedLines } from "@/features/usdc/escrow-lines";
import { useSideName } from "@/features/cake/answer-names";
import { answersFor, cakeFlags, cakeOf } from "@/features/cake/view";
import { OPEN_ACCOUNT } from "@/features/usdc/copy-usdc";
import { isWin } from "@/features/victory/model";
import { winCampaignOf } from "@/features/victory/present";
import { useEntryWin } from "@/features/victory/use-win";
import { WinBox } from "@/features/victory/win-box";
import { exactSol, OPENER, WAITING, YOURS } from "./copy-states";
import type { PageData } from "./load";
import { openerViewOf, pageStateOf, yourPayoutOf, type YourPayout } from "./states";

function PayoutLine({ payout, money }: { payout: YourPayout; money: Money }) {
  const sideName = useSideName();
  const sol4 = (v: bigint) => figure(v, money);
  const exactSol = (v: bigint) => exactOf(v, money);
  switch (payout.kind) {
    case "none":
      return null;
    case "estimate":
      return (
        <>
          {payout.ifYes !== null ? <p className="m-0 tabular-nums">{YOURS.ifWins(sideName("yes"), sol4(payout.ifYes), money)}</p> : null}
          {payout.ifNo !== null ? <p className="m-0 tabular-nums">{YOURS.ifWins(sideName("no"), sol4(payout.ifNo), money)}</p> : null}
          <p className="m-0 text-xs text-muted">{YOURS.estimateNote}</p>
        </>
      );
    case "ifConfirmed":
      return (
        <p className="m-0 tabular-nums">
          {(payout.estimate ? YOURS.ifConfirmedEst : YOURS.ifConfirmed)(exactSol(payout.amount), money)}
        </p>
      );
    case "owed":
      return (
        <>
          <p className="m-0 font-semibold tabular-nums">{YOURS.owed(exactSol(payout.amount), money)}</p>
          {payout.amount === 0n ? <p className="m-0 text-xs text-muted">{YOURS.lost}</p> : null}
          <p className="m-0 text-xs text-muted">{YOURS.deposit}</p>
        </>
      );
    case "received":
      return (
        <>
          <p className="m-0 font-semibold tabular-nums text-yes-fg">{YOURS.received(exactSol(payout.amount), money)}</p>
          {payout.amount === 0n ? <p className="m-0 text-xs text-muted">{YOURS.lost}</p> : null}
        </>
      );
    case "settledUnread":
      return <p className="m-0 text-sm text-muted">{YOURS.unread}</p>;
  }
}

function useClaimFloor(needed: boolean): bigint | null {
  const [floor, setFloor] = useState<bigint | null>(null);
  useEffect(() => {
    if (!needed) return;
    let live = true;
    // The wallet pays one signature's fee (5,000 lamports, no priority fee) and must stay at the minimum after it.
    rentExemptMinimum(rpc, 0)
      .then((rent) => live && setFloor(tx.claimFloor(rent, tx.LAMPORTS_PER_SIGNATURE)))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [needed]);
  return floor;
}

function OpenerLines({ data, onChange }: { data: PageData; onChange: () => void }) {
  const view = openerViewOf(data.campaign);
  const reserved = view?.share.status === "reserved";
  const floor = useClaimFloor(reserved);
  if (!view) return null;
  const { share } = view;
  const money = moneyOf(data.campaign.currency);
  const amount = (v: bigint) => exactOf(v, money);
  return (
    <div className="space-y-2 border-t border-line pt-3 text-sm">
      <b className="block text-xs text-muted">{OPENER.title}</b>
      {share.status !== "none" ? (
        <p className="m-0 tabular-nums">
          {OPENER.share(amount(share.amount), money)} ·{" "}
          {money === "USDC" && share.status === "reserved" ? OPEN_ACCOUNT.held : OPENER.status[share.status]}
        </p>
      ) : null}
      {share.status === "reserved" && money === "SOL" ? (
        <>
          <p className="m-0 text-muted">{OPENER.reserved}</p>
          {floor !== null ? <p className="m-0 text-muted">{OPENER.reservedHow(exactSol(floor))}</p> : null}
          <ClaimButton campaign={data.address} amount={share.amount} onDone={onChange} />
        </>
      ) : null}
      {view.prizeBack > 0n ? (
        <p className="m-0 tabular-nums">
          {OPENER.prize(amount(view.prizeBack), money)}
          {view.openingFeeBack > 0n ? ` · ${OPENER.openingFee(amount(view.openingFeeBack), money)}` : ""}
          {view.prizeSent ? ` · ${OPENER.sent}` : ` · ${WAITING}`}
        </p>
      ) : null}
    </div>
  );
}

type PanelProps = { data: PageData; wallet: string | null; round: number; onChange: () => void; question: string };

export function PayoutPanel(props: PanelProps) {
  const sideName = useSideName();
  const { data, wallet } = props;
  const state = pageStateOf(data.campaign, data.view, data.chain);
  // What reached the baker once the Entry is gone (the pot's payout and the Turbo's), and what went in.
  const settled = useEntryWin(data, wallet, state, props.round);
  // Sprint 47: a kind 19 house demonstration has no win-share link (features/cake).
  const winCampaign = useMemo(
    () => {
      const cake = cakeOf(data.campaign, data.metric);
      return { ...winCampaignOf(data.campaign), demo: cakeFlags(cake).demo, answers: answersFor(data.campaign, cake) };
    },
    [data.campaign, data.metric],
  );
  const mine = data.mine && data.mine.amountYes + data.mine.amountNo > 0n ? data.mine : null;
  const payout = yourPayoutOf({
    campaign: data.campaign,
    state,
    mine,
    settled: settled.received,
    entered: settled.touched,
  });
  const won = payout.kind === "received" && wallet !== null && settled.win !== null && isWin(settled.win);
  const isCreator = wallet !== null && wallet === data.campaign.creator;
  // Sprint 37b: a co-creator (path B) has a part of the creator share too, which may be held in its escrow.
  const isCoCreator = wallet !== null && wallet === data.campaign.coCreator;
  if (payout.kind === "none" && !isCreator && !isCoCreator) return null;
  const money = moneyOf(data.campaign.currency);
  const sides = mine
    ? [
        mine.amountYes > 0n && `${sideName("yes")} ${exactOf(mine.amountYes, money)} ${money}`,
        mine.amountNo > 0n && `${sideName("no")} ${exactOf(mine.amountNo, money)} ${money}`,
      ]
        .filter(Boolean)
        .join(" and ")
    : "";
  return (
    <section
      aria-labelledby="mine-title"
      className="panel cp-mine space-y-2"
      data-payout={payout.kind}
    >
      <h2 id="mine-title" className="panel-head">
        <Receipt className="size-[15px]" aria-hidden="true" />
        {YOURS.title}
      </h2>
      {sides ? <p className="m-0 text-sm">{YOURS.sides(sides)}</p> : null}
      <div className="space-y-1 text-sm">
        <PayoutLine payout={payout} money={money} />
      </div>
      {won && wallet && settled.win ? (
        <WinBox address={data.address} data={winCampaign} wallet={wallet} win={settled.win} question={props.question} />
      ) : null}
      {isCreator ? <OpenerLines data={data} onChange={props.onChange} /> : null}
      {money === "USDC" ? (
        <UsdcOwedLines campaign={data.address} wallet={wallet} owed round={props.round} onSent={props.onChange} />
      ) : null}
    </section>
  );
}
