/**
 * Purpose: a closed campaign's page (2026-11-12). Once a campaign is paid and the program closes its account, the
 *          chain holds nothing to read at the id's address; the indexer's events still do. The page shows what they say:
 *          the question (the live page's own sentence), the result and, for a void, its public reason, the pot by side,
 *          how many entered, what was paid out, and the dates; then the parts every campaign page has (the report link,
 *          the connected wallet's USDC still owed in an escrow). An address that carried more than one campaign lists
 *          them all, each its own link by opening, and says which one this page shows. Since 2026-11-13 a refund
 *          (one side only, or nobody entered) says so, with the live page's rule, instead of "Paid". Since 2026-11-14 the
 *          connected wallet's paid win shows here too, with the Victory Screen (features/victory/closed-win.tsx). Since
 *          2026-11-17 the header ends with Share, its link naming this opening; none when the team unlisted it.
 * Version: 0.5.0 (Sprint 48: kind 19 named from its Cake route, features/cake/route-names.ts; 0.4.0, Share; 0.3.0)
 * Sprint:  11 (site: campaign page and entry); 12; the closed campaigns' history; 48
 */
"use client";

import Link from "next/link";
import { ArrowLeft, Clock, Vault } from "lucide-react";
import type { ClosedCampaign } from "@brot/sdk/schemas";

import { SplitBar } from "@/components/ui/split-bar";
import { StateChip } from "@/components/ui/state-chip";
import { shortAddress } from "@/lib/brot";
import { KINDS } from "@/features/campaigns/card-parts";
import { checkinEventOf } from "@/features/campaigns/checkin-day";
import { TOKEN_KINDS, useCurveTokens } from "@/features/campaigns/curve-names";
import { kindName } from "@/features/campaigns/readings";
import { assetOf, questionOf } from "@/features/campaigns/sentence";
import { CampaignShare } from "@/features/campaign-share/campaign-share";
import { shareable } from "@/features/campaign-share/share-text";
import { chance } from "@/features/entry/estimate";
import { ReportCampaign } from "@/features/report/report-campaign";
import type { Unlisted } from "@/features/report/unlisted";
import { TokenLabel } from "@/features/tokens/token-label";
import { CURRENCY } from "@/features/usdc/copy-usdc";
import { exactOf } from "@/features/usdc/money";
import { ClosedWin } from "@/features/victory/closed-win";
import { titleOf } from "./campaign-header";
import { CLOSED, closedChip, closedFacts } from "./closed-view";
import { ClosedEscrow } from "./closed-escrow";
import { KIND_NAME, PAGE, POT } from "./copy";
import { SPONSOR } from "./copy-v5";
import { utc } from "./format";
import { kindAnswers } from "@/features/cake/view";
import { useClosedCake } from "@/features/cake/route-names";

const row = (label: string, value: string, testid?: string) => (
  <p className="cp-total" key={label}>
    <span>{label}</span>
    <b className="num" data-testid={testid}>
      {value}
    </b>
  </p>
);

export function ClosedCampaignPage(props: {
  item: ClosedCampaign;
  /** Every closed opening of the address, newest close first (this one included). */
  all: readonly ClosedCampaign[];
  idParam: string;
  wallet: string | null;
  unlisted: Unlisted | null;
}) {
  const { item } = props;
  const kind = kindName(item);
  const pool = TOKEN_KINDS.includes(item.kind) ? item.metric_account : null;
  const cake = useClosedCake(item);
  const curves = useCurveTokens(pool ? [pool] : []);
  const [curve, token, unit] = pool
    ? [curves.nameOf(pool), curves.tokenOf(pool), curves.unitOf(pool)]
    : [null, null, null];
  const question = questionOf({
    ...{ kind: item.kind, direction: item.direction, feedIdHex: item.feed_id, target: item.target },
    ...{ priceExponent: item.price_exponent, metricAccount: item.metric_account },
    accountName: curve ?? cake?.sentence ?? null,
    deadlineAt: BigInt(item.deadline_at),
    poolUnit: unit,
  });
  const name =
    curve ??
    ((kind === "price" || kind === "close" ? assetOf(item.feed_id) : null) ||
      (kind === "checkins" ? checkinEventOf(item.metric_account) : null) ||
      shortAddress(item.metric_account));
  const f = closedFacts(item, cake?.names);
  const odds = chance(BigInt(item.pool_yes), BigInt(item.pool_no));
  const names = cake?.names ?? kindAnswers(item.kind); // kind 19: its Cake route's names, else the neutral pair
  const side = (key: "yes" | "no", amount: string) => (
    <div key={key} className={key === "yes" ? "cp-side-yes" : "cp-side-no"}>
      <small>{names[key]}</small>
      <strong className="num">{odds ? `${odds[key]}%` : "–"}</strong>
      <span>{POT.onSide(amount, names[key], f.money)}</span>
    </div>
  );
  const opened = `${
    item.creator_is_team
      ? PAGE.openedByTeam
      : PAGE.openedBy(shortAddress(item.creator), exactOf(BigInt(item.prize_lamports), f.money), f.money)
  } · ${utc(BigInt(item.opens_at))}`;
  const unlisted = shareable(props.unlisted, item.id, item.opens_at) ? null : props.unlisted;
  return (
    <div className="cp-main" data-testid="closed-page">
      <header className="cp-head">
        <Link href="/" className="cp-back">
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          {PAGE.back}
        </Link>
        <div className="cp-eyebrow">
          <span className={`chip cp-kind kind-${kind}`}>
            <span aria-hidden="true">{KINDS[kind].tile}</span>
            {cake?.kindName ?? KIND_NAME[kind]}
          </span>
          {token ? <TokenLabel token={token} className="cp-name" /> : <span className="cp-name">{name}</span>}
          <span className="cp-state">
            <StateChip state={f.chip} />
            {item.creator_is_team ? <span className="chip">{PAGE.team}</span> : null}
            {f.money === "USDC" ? <span className="chip">{CURRENCY.tag}</span> : null}
          </span>
          {unlisted ? null : <CampaignShare id={item.id} question={question} opening={item.opening} />}
        </div>
        <h1 className="cp-title">{titleOf(question, BigInt(item.id))}</h1>
        <p className="cp-by">{opened}</p>
      </header>
      <section aria-labelledby="closed-result" className="panel">
        <h2 id="closed-result" className="panel-head">
          <Vault className="size-[15px]" aria-hidden="true" />
          {CLOSED.title}
        </h2>
        {row(CLOSED.result, f.result, "closed-result")}
        {f.why ? <p className="cp-pot-note">{f.why}</p> : null}
        {f.rule.map((line) => (
          <p className="cp-pot-note" key={line} data-testid="closed-rule">
            {line}
          </p>
        ))}
        {row(f.paidLabel, `${f.paid} ${f.money}`, "closed-paid")}
        <p className="cp-pot-note">
          {BigInt(item.paid_total) === 0n ? CLOSED.noPayout : CLOSED.paidTo(f.paidBakers, f.money)}
        </p>
        <p className="cp-pot-note">{CLOSED.settled}</p>
      </section>
      <ClosedWin item={item} wallet={props.wallet} question={question} />
      <section aria-labelledby="closed-pot" className="panel">
        <h2 id="closed-pot" className="panel-head">
          <Vault className="size-[15px]" aria-hidden="true" />
          {POT.title}
          <span className="hint">{POT.bakers(f.entries)}</span>
        </h2>
        {odds ? <div className="cp-chance">{[side("yes", f.yes), side("no", f.no)]}</div> : <p>{POT.noEntries}</p>}
        <SplitBar
          yes={Number(item.pool_yes)}
          no={Number(item.pool_no)}
          prize={Number(item.prize_lamports)}
          sponsor={Number(item.sponsor_prize_lamports)}
          names={names}
        />
        {f.prize ? <p className="cp-prize">{POT.prize(f.prize, f.money)}</p> : null}
        {f.sponsor ? <p className="cp-prize">{SPONSOR.added(f.sponsor, f.money)}</p> : null}
        {row(POT.pot, `${f.pot} ${f.money}`, "closed-pot")}
      </section>
      <section aria-labelledby="closed-dates" className="panel">
        <h2 id="closed-dates" className="panel-head">
          <Clock className="size-[15px]" aria-hidden="true" />
          {CLOSED.datesTitle}
        </h2>
        {f.dates.map(([label, value]) => row(label, value))}
      </section>
      {props.all.length > 1 ? (
        <section aria-labelledby="closed-reused" className="panel" data-testid="closed-reused">
          <h2 id="closed-reused" className="panel-head">
            {CLOSED.reused}
          </h2>
          <p className="cp-pot-note">{CLOSED.reusedNote}</p>
          <ul className="m-0 grid list-none gap-1 p-0 text-sm">
            {props.all.map((o) => {
              const text = CLOSED.other(
                o.opening,
                { paid: "paid", refunded: "refunded", void: "voided" }[closedChip(o)],
                o.closed_at === null ? CLOSED.unknownDate : utc(BigInt(o.closed_at)),
              );
              return (
                <li key={o.opening}>
                  {o.opening === item.opening ? (
                    <span aria-current="page">
                      {text} ({CLOSED.here})
                    </span>
                  ) : (
                    <Link href={`/c/${o.id}?opening=${o.opening}`}>{text}</Link>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
      <ReportCampaign id={props.idParam} unlisted={unlisted} />
      <ClosedEscrow id={BigInt(item.id)} wallet={props.wallet} />
    </div>
  );
}
