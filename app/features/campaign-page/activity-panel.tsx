/**
 * Purpose: the recent entries and the chance history (L-23, answered yes), read from the chain's `EntryAdded` events
 *          (activity.ts) once per page view and again after an entry lands: the chart of the YES share after each
 *          entry, and the list of entries (side, amount, wallet, when), which is also the chart's table view.
 *          Since Sprint 34 each entry carries its flags (flags.ts) in the list, ringed on the chart, with the notice.
 * Version: 0.2.0 (Sprint 34: the flags)
 * Sprint:  11 (site: campaign page and entry); 34
 */
"use client";

import { useEffect, useState } from "react";
import { Clock } from "lucide-react";

import { shortAddress } from "@/lib/brot";
import { explorerTx } from "@/lib/config";
import { rpc } from "@/lib/rpc";
import { figure, moneyOf } from "@/features/usdc/money";
import { Skeleton } from "@/components/ui/skeleton";
import { ACTIVITY } from "./copy";
import { chanceHistory, readActivity, ACTIVITY_LIMIT, type ActivityItem } from "./activity";
import { ChanceChart } from "./chance-chart";
import { FLAGS } from "./copy-v5";
import { flagsOf, marked, type FlagContext } from "./flags";
import { utc } from "./format";
import { useSideName } from "@/features/cake/answer-names";

type Loaded = { campaign: string; items: ActivityItem[] | null };

export function ActivityPanel({
  campaign,
  round,
  flags,
  currency = 0,
}: {
  campaign: string;
  round: number;
  /** Sprint 37b: the campaign's currency (`Currency`), every amount in it. */
  currency?: number;
  /** Who is flagged on this campaign (flags.ts); `null` until the sponsors are read. */
  flags: FlagContext | null;
}) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  useEffect(() => {
    let live = true;
    readActivity(rpc, campaign).then(
      (items) => live && setLoaded({ campaign, items }),
      () => live && setLoaded({ campaign, items: null }),
    );
    return () => {
      live = false;
    };
  }, [campaign, round]);
  const current = loaded && loaded.campaign === campaign ? loaded : null;
  const items = current?.items;
  return (
    <section aria-labelledby="activity-title" className="panel space-y-3">
      <h2 id="activity-title" className="panel-head">
        <Clock className="size-[15px]" aria-hidden="true" />
        {ACTIVITY.title}
        <span className="hint">{ACTIVITY.hint(ACTIVITY_LIMIT)}</span>
      </h2>
      {!current ? (
        <Skeleton className="h-40" />
      ) : items === null || items === undefined ? (
        <p className="m-0 text-sm text-warn">{ACTIVITY.failed}</p>
      ) : items.length === 0 ? (
        <p className="m-0 text-sm text-muted">{ACTIVITY.none}</p>
      ) : (
        <ActivityItems items={items} flags={flags} currency={currency} />
      )}
    </section>
  );
}

/** The loaded entries: the chance chart, the flags' notice and the list, each side by its answer's name (Sprint 47). */
export function ActivityItems(props: { items: readonly ActivityItem[]; flags: FlagContext | null; currency: number }) {
  const { items, flags, currency } = props;
  const sideName = useSideName();
  return (
    <>
      <ChanceChart
        points={chanceHistory(items)}
        label={ACTIVITY.historyOf(sideName("yes"))}
        marks={flags ? items.map((item) => marked(flagsOf(item, flags))) : undefined}
      />
      <p className="m-0 text-xs text-muted" data-notice="flags">
        {FLAGS.notice}
      </p>
      <ol className="m-0 list-none space-y-1 p-0 text-sm">
        {[...items].reverse().map((item) => (
          <li
            key={item.signature + item.seq}
            className="flex flex-wrap items-baseline gap-x-3 border-t border-line pt-1"
          >
            <b className={item.side === "yes" ? "text-yes-fg" : "text-no-fg"}>{sideName(item.side)}</b>
            <span className="tabular-nums">
              {figure(item.amount, moneyOf(currency))} {moneyOf(currency)}
            </span>
            <span className="font-mono text-xs text-muted">{shortAddress(item.baker)}</span>
            {flags
              ? flagsOf(item, flags).map((flag) => (
                  <span key={flag} data-flag={flag} className="rounded-sm border border-line px-1.5 text-[11px]">
                    {FLAGS[flag]}
                  </span>
                ))
              : null}
            <a
              href={explorerTx(item.signature)}
              target="_blank"
              rel="noreferrer"
              className="ml-auto text-xs text-muted underline"
            >
              {item.blockTime === null ? "tx" : utc(item.blockTime)}
            </a>
          </li>
        ))}
      </ol>
    </>
  );
}
