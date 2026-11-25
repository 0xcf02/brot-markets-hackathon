/**
 * Purpose: one win on "My wins" (2026-11-14): the whole card opens the campaign's page with its Victory Screen
 *          (`/c/<id>?win=1`, as the win notification does). It shows Baked's art in the pot's coin, which side won
 *          and when, the campaign's sentence, the sides the wallet held, what went in and what came back, the amount
 *          won and the multiple, in the Victory Screen's counts. A win whose campaign id could not be read (a closed
 *          campaign the indexer did not answer for) shows the same lines without the link.
 * Version: 0.1.0
 * Sprint:  12 (site: my entries and campaign states), outside the roadmap, 2026-11-14
 */
"use client";

import Link from "next/link";

import { asset } from "@/lib/base-path";
import { ART } from "@/features/victory/card-draw";
import { amountOf, shortDayOf } from "@/features/victory/present";
import { exactOf } from "@/features/usdc/money";
import { WINS } from "./copy";
import type { WinItem } from "./model";
import { kindAnswers } from "@/features/cake/view";

export function WinCard({ win }: { win: WinItem }) {
  const { row, money } = win;
  const day = win.at !== null ? shortDayOf(win.at) : null;
  const body = (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element -- the site's own picture, already sized */}
      <img
        src={asset(ART[money])}
        alt={WINS.artAlt(money)}
        width={56}
        height={56}
        className="size-12 sm:size-14"
      />
      <div className="min-w-0 space-y-1">
        {win.answer ? (
          <p className="m-0 text-xs font-semibold text-muted">
            {WINS.answered((win.row.answers ?? kindAnswers(win.row.sentence?.kind ?? ""))[win.answer === "Yes" ? "yes" : "no"], day)}
          </p>
        ) : null}
        <p className="m-0 font-semibold text-accent-soft">{row.title}</p>
        <p className="m-0 text-xs text-muted tabular-nums">
          {WINS.youHad(win.sides)} ·{" "}
          {WINS.flow(`${exactOf(win.entered, money)} ${money}`, `${exactOf(win.received, money)} ${money}`)}
        </p>
      </div>
      {/* On a phone the amount takes the card's whole width under the lines; beside them from 640 px. */}
      <div className="col-span-2 flex flex-wrap items-baseline gap-x-3 gap-y-1 sm:col-span-1 sm:block sm:text-right">
        <b className="num block whitespace-nowrap text-2xl">+{amountOf(win.net, money)}</b>
        <span className="text-sm font-semibold text-accent-soft">{win.multiple}</span>
        {row.id ? <span className="ml-auto text-xs text-muted sm:ml-0 sm:block">{WINS.open} →</span> : null}
      </div>
    </>
  );
  const layout =
    "panel grid grid-cols-[48px_minmax(0,1fr)] items-center gap-x-4 gap-y-2 sm:grid-cols-[56px_minmax(0,1fr)_auto]";
  return (
    <li data-win={row.campaign}>
      {row.id ? (
        <Link href={`/c/${row.id}?win=1`} className={`${layout} transition-colors hover:border-accent`}>
          {body}
        </Link>
      ) : (
        <div className={layout}>{body}</div>
      )}
    </li>
  );
}
