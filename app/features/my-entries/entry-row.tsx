/**
 * Purpose: one row of "My entries": the campaign's sentence (a link to its page), its state, the wallet's sides, what
 *          the entry returns or is owed, what it received (from the settlement events), and for the campaign's creator
 *          the 1% and any prize or opening fee returned, with "Receive" only for a reserved share. Amounts owed or
 *          received are exact to the lamport; estimates say so.
 *          Since Sprint 34 the Turbo rows: what was paid on top, and the Turbo part of what reached the baker; and the
 *          part a voucher paid, which was never the baker's. Since Sprint 43 a graduation row's token under its
 *          sentence (TokenLabel: icon, ticker, mint). On a paid win, "See your win": the campaign's page with the
 *          Victory Screen open. Since 2026-11-14 (the dashboard, dashboard.ts) a closed campaign shows its state chip as
 *          the cards do, but "Paid" only when it paid this wallet ("Settled" when it paid others), a finished one its
 *          answer, each its pot, a win its multiple; and no amount of nothing is
 *          written ("Received: 0 SOL", "If this result stands: 0 SOL"), since the founder asked for no loss on the page.
 * Version: 0.2.4 (2026-11-14: the chip, answer, pot and multiple, no zero amount; 0.2.3, the Victory Screen's link; 0.2.2, Sprint 43: the token's label; 0.2.1, the voucher's part)
 * Sprint:  12 (site: my entries and campaign states); 34; 43
 */
"use client";

import Link from "next/link";

import { StateChip } from "@/components/ui/state-chip";
import { ClaimButton } from "@/features/claim/claim-button";
import { exactOf, figure, type Money } from "@/features/usdc/money";
import { UsdcOwedLines } from "@/features/usdc/escrow-lines";
import { useWallet } from "@solana/wallet-adapter-react";
import { TURBO } from "@/features/entry/copy-turbo";
import { CAKE_COPY } from "@/features/cake/copy";
import { exactSol, OPENER, WAITING, YOURS } from "@/features/campaign-page/copy-states";
import type { YourPayout } from "@/features/campaign-page/states";
import { TokenLabel } from "@/features/tokens/token-label";
import { WIN } from "@/features/victory/copy";
import { multipleOf, winOfRow } from "@/features/victory/model";
import { MINE } from "./copy";
import { placeOf, potOf } from "./dashboard";
import type { Row } from "./model";
import { totalOf } from "./received";
import { kindAnswers } from "@/features/cake/view";

function payoutText(p: YourPayout, money: Money, kind?: string, named?: Row["answers"]): string | null {
  const sol4 = (v: bigint) => figure(v, money);
  // Sprint 47: a kind 19 row names its answers neutrally, never YES or NO (its page names them by its Cake).
  const names = kind === "CakeAnswer" ? (named ?? CAKE_COPY.neutral) : { yes: "YES", no: "NO" };
  const exactSol = (v: bigint) => exactOf(v, money);
  // Nothing back is a loss, and the page names none (2026-11-14).
  if ((p.kind === "ifConfirmed" || p.kind === "owed" || p.kind === "received") && p.amount === 0n) return null;
  switch (p.kind) {
    case "none":
      return null;
    case "estimate":
      return [
        p.ifYes !== null && YOURS.ifWins(names.yes, sol4(p.ifYes), money),
        p.ifNo !== null && YOURS.ifWins(names.no, sol4(p.ifNo), money),
      ]
        .filter(Boolean)
        .join(" · ");
    case "ifConfirmed":
      return (p.estimate ? YOURS.ifConfirmedEst : YOURS.ifConfirmed)(exactSol(p.amount), money);
    case "owed":
      return YOURS.owed(exactSol(p.amount), money);
    case "received":
      return YOURS.received(exactSol(p.amount), money);
    case "settledUnread":
      return YOURS.unread;
  }
}

export function EntryRow({ row: given, onChange }: { row: Row; onChange: () => void }) {
  // Sprint 49: a closed kind 19 row names its answers from the indexer's `cake`; the neutral pair without one.
  const names = given.answers ?? kindAnswers(given.sentence?.kind ?? "");
  const row = { ...given, money: given.money ?? ("SOL" as const) };
  const wallet = useWallet().publicKey?.toBase58() ?? null;
  const owed = given.payout.kind === "owed" || given.opener?.share.status === "due" || given.opener?.share.status === "reserved";
  const sides = [
    row.sides.yes > 0n && `${names.yes} ${exactOf(row.sides.yes, row.money)} ${row.money}`,
    row.sides.no > 0n && `${names.no} ${exactOf(row.sides.no, row.money)} ${row.money}`,
  ]
    .filter(Boolean)
    .join(" and ");
  const payout = payoutText(row.payout, row.money, row.sentence?.kind, row.answers);
  const win = winOfRow(row.sides, row.received);
  const answer = row.answer ?? row.ended?.outcome ?? null;
  const pot = potOf(row);
  // On this page "Paid" means paid to this wallet: a campaign that paid others is "Settled" here (2026-11-14).
  const state = row.state !== "closedAccount" ? row.state : (row.ended?.chip ?? null);
  const chip = state === "paid" && placeOf(row) === "ended" ? null : state;
  const fromOpening = row.received.asCreator + row.received.prize + row.received.openingFee;
  const share = row.opener?.share;
  return (
    <li
      className="panel space-y-2"
      data-campaign={row.campaign}
      data-payout={row.payout.kind}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {chip ? (
          <StateChip state={chip} />
        ) : (
          <span className="rounded-full bg-raised px-2 py-0.5 text-[11px] font-semibold">{MINE.closedAccount}</span>
        )}
        {answer ? <span className="text-xs font-semibold">{MINE.answer(answer, names)}</span> : null}
        {pot !== null && pot > 0n ? (
          <span className="text-xs text-muted tabular-nums">{MINE.pot(figure(pot, row.money), row.money)}</span>
        ) : null}
        {row.isCreator ? <span className="text-xs text-muted">{MINE.created}</span> : null}
      </div>
      {row.id ? (
        <Link href={`/c/${row.id}`} className="block font-semibold hover:underline">
          {row.title}
        </Link>
      ) : (
        <p className="m-0 font-semibold">{row.title}</p>
      )}
      {row.token ? <TokenLabel token={row.token} className="text-sm" /> : null}
      {sides ? <p className="m-0 text-sm">{MINE.youEntered(sides)}</p> : null}
      {row.sides.voucher ? (
        <p className="m-0 text-xs text-muted tabular-nums" data-row="voucher-part">
          {MINE.byVoucher(exactSol(row.sides.voucher))}
        </p>
      ) : null}
      {row.sides.turbo ? (
        <p className="m-0 text-xs text-muted tabular-nums" data-row="turbo-paid">
          {TURBO.rowPaid(exactOf(row.sides.turbo, row.money), row.money)}
        </p>
      ) : null}
      {payout ? (
        <p className="m-0 text-sm tabular-nums">
          {payout}
          {win ? <b className="text-accent-soft"> · {multipleOf(win)}</b> : null}
        </p>
      ) : null}
      {row.id && win ? (
        <Link href={`/c/${row.id}?win=1`} className="inline-block text-sm font-semibold text-accent-soft hover:underline">
          {WIN.see} →
        </Link>
      ) : null}
      {row.received.turbo > 0n ? (
        <p className="m-0 text-xs text-muted tabular-nums" data-row="turbo-back">
          {TURBO.rowBack(exactOf(row.received.turbo, row.money), row.money)}
        </p>
      ) : null}
      {row.state === "closedAccount" && !row.ended ? <p className="m-0 text-xs text-muted">{MINE.closedText}</p> : null}
      {row.received.shareAtClose ? (
        <p className="m-0 text-sm tabular-nums">{OPENER.atClose(exactOf(row.received.asCreator, row.money), row.money)}</p>
      ) : null}
      {share && share.status !== "none" ? (
        <p className="m-0 text-sm tabular-nums">
          {OPENER.share(exactOf(share.amount, row.money), row.money)} · {OPENER.status[share.status]}
        </p>
      ) : null}
      {share?.status === "reserved" ? (
        <div className="space-y-1 text-sm">
          <p className="m-0 text-muted">{OPENER.reserved}</p>
          <ClaimButton campaign={row.campaign} amount={share.amount} onDone={onChange} />
        </div>
      ) : null}
      {row.opener && row.opener.prizeBack > 0n ? (
        <p className="m-0 text-sm tabular-nums">
          {OPENER.prize(exactOf(row.opener.prizeBack, row.money), row.money)}
          {row.opener.openingFeeBack > 0n ? ` · ${OPENER.openingFee(exactOf(row.opener.openingFeeBack, row.money), row.money)}` : ""}
          {row.opener.prizeSent ? ` · ${OPENER.sent}` : ` · ${WAITING}`}
        </p>
      ) : null}
      {fromOpening > 0n && row.payout.kind !== "received" ? (
        <p className="m-0 text-sm font-semibold tabular-nums">{YOURS.received(exactOf(totalOf(row.received), row.money), row.money)}</p>
      ) : null}
      {/* 37b's fix round: a USDC payout held in an escrow or for a missing account shows here, after the close too. */}
      {row.money === "USDC" ? (
        <UsdcOwedLines campaign={row.campaign} wallet={wallet} owed={owed} round={0} onSent={onChange} />
      ) : null}
    </li>
  );
}
