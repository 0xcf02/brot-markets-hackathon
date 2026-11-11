/**
 * Purpose: section 4 of the creation box, "Cost" (spec 3.12; TP §3.4.10, §3.4.16; P-3): the tier (tier-cards.tsx,
 *          priced and split by the config's tier table), the charge at Pyth's SOL/USD price minus its confidence
 *          band with its publish time, the money table in exact lamports (the prize, the opening fee, `max_lamports`,
 *          the rent of the three new accounts returned at close, the network fee, the total now and at most), what a
 *          campaign with no entry keeps, and the wallet's balance against the most the opening can take. Priced from
 *          the tier alone, "not priced yet" until the SOL/USD price allows it; a Levain credit opens it free, with a
 *          prize of 0 unless the creator adds one. The box's own stops and the fees on entries are said once, elsewhere.
 *          Since Sprint 34 the three tier cards replace the amount, an opening with a Levain credit is free (its sheet
 *          here), and no team-key variant is left.
 * Version: 0.3.1 (Sprint 37b: the currency, a co-creator, the USDC cost; 0.3.0, Sprint 34; 0.2.1, Sprint 24's review: the chosen tier's split, the marker's rent)
 * Sprint:  19 (site: open a campaign)
 */
"use client";

import { useId, type ReactNode } from "react";

import { Card } from "@/components/ui/card";
import { cx } from "@/components/ui/cx";
import { formatUtc } from "@/lib/brot";
import { CLUSTER } from "@/lib/config";
import { FAUCET_URL } from "@/features/wallet/wallet-state";
import { sol4 } from "../entry/amount";
import { issuesAt, readyToReview, type BoxCheck } from "./check";
import { BOX } from "./copy";
import { MONEY, NO_ENTRY_RULE, OPEN_DEVNET, RETURNS_DEVNET } from "./copy-money";
import { CREDIT } from "./copy-v5";
import type { Draft } from "./draft";
import { TierCards } from "./tier-cards";
import { CoCreatorFields } from "../co-creator/co-creator-fields";
import { CurrencyChoice } from "../usdc/currency-choice";
import { UsdcCost } from "../usdc/usdc-cost";
import type { OpeningCredits } from "@brot/sdk/read";
import { pct } from "./preview-parts";
import { exactSol, NETWORK_FEE, shownTerms, usdSplit, usdText } from "./quote";
import type { BoxWorld } from "./reads";

const Row = ({
  label,
  note,
  children,
  total,
}: {
  label: string;
  note?: string;
  children: ReactNode;
  total?: boolean;
}) => (
  <div
    className={cx(
      "grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 border-t border-line py-1.5 text-sm",
      total && "font-bold",
    )}
  >
    <dt>
      {label}
      {note ? <small className="block text-xs font-normal text-muted">{note}</small> : null}
    </dt>
    <dd className="text-right tabular-nums">{children}</dd>
  </div>
);

export function CostSection({
  draft,
  setDraft,
  check,
  world,
  wallet,
  balance,
  credits,
  action,
}: {
  /** Sprint 34: the wallet's Levain credits record, and the credit opening's sheet when the draft uses one. */
  credits: OpeningCredits | null;
  action: ReactNode;
  draft: Draft;
  setDraft: (change: (d: Draft) => Draft) => void;
  check: BoxCheck | null;
  world: BoxWorld | null;
  wallet: string | null;
  balance: bigint | null;
}) {
  const id = useId();
  const credit = draft.credit;
  const q = draft.credit ? null : (check?.quote ?? null);
  const config = world?.config ?? null;
  const terms = config ? shownTerms(config, check?.args?.tier) : null;
  const split = q && terms ? usdSplit(q.openingUsd, terms.prizeBps) : null;
  const prizeBps = terms?.prizeBps ?? 8_500;
  // A USDC credit opening's token vault is one more rent, as the total and the act count it (2026-11-11 review, L-1).
  const tokenVault = draft.currency === "usdc" ? (world?.rents.tokenVault ?? 0n) : 0n;
  const rent = world ? world.rents.campaign + world.rents.vault + world.rents.question + tokenVault : null;
  return (
    <Card as="section" aria-labelledby={`${id}-h`} className="space-y-3 p-4 [grid-area:cost]">
      <h2 id={`${id}-h`} className="op-h">
        <span className="op-n" aria-hidden="true">
          4
        </span>
        {BOX.cost}
      </h2>
      <TierCards
        draft={draft}
        setDraft={setDraft}
        config={config}
        credits={credits}
        now={world?.clock.unixTimestamp ?? null}
        issues={check ? issuesAt(check, "usd") : []}
      />
      <CurrencyChoice draft={draft} setDraft={setDraft} config={config} />
      <CoCreatorFields draft={draft} setDraft={setDraft} config={config} />
      {draft.currency === "usdc" && !credit ? (
        <UsdcCost check={check} world={world} />
      ) : (
        <>
      {q && split && !credit ? (
        <p className="text-sm" data-testid="charge-line">
          <b className="block font-display text-3xl tabular-nums">{exactSol(q.paid)} SOL</b>
          <span className="text-xs text-muted">
            {MONEY.charge(split.total, exactSol(q.paid), usdText(q.price, q.exponent), formatUtc(q.publishTime))}
          </span>
        </p>
      ) : null}
      <dl data-testid="money">
        {credit ? (
          <Row label={MONEY.opening} note={CREDIT.lead}>
            {CREDIT.free}
          </Row>
        ) : !q ? (
          <Row label={MONEY.opening} note={MONEY.notPricedNote}>
            {MONEY.notPriced}
          </Row>
        ) : (
          <>
            <Row label={MONEY.prize(pct(prizeBps))} note={MONEY.prizeNote}>
              {exactSol(q.prize)} SOL
            </Row>
            <Row label={MONEY.fee(pct(10_000 - prizeBps))} note={MONEY.feeNote}>
              {exactSol(q.fee)} SOL
            </Row>
            <Row label={MONEY.most} note={MONEY.mostNote}>
              {exactSol(q.maxLamports)} SOL
            </Row>
          </>
        )}
        {rent !== null ? (
          <Row label={MONEY.rent} note={MONEY.rentNote}>
            {exactSol(rent)} SOL
          </Row>
        ) : null}
        <Row label={MONEY.network}>≈ {exactSol(NETWORK_FEE)} SOL</Row>
        {check?.total !== null && check?.total !== undefined ? (
          <Row
            label={MONEY.total}
            total
            note={q && !credit && check.maxTotal !== null ? MONEY.atMost(exactSol(check.maxTotal)) : undefined}
          >
            ≈ {exactSol(check.total)} SOL
          </Row>
        ) : world ? (
          <Row label={MONEY.total} total>
            –
          </Row>
        ) : null}
      </dl>
        </>
      )}
      {CLUSTER === "devnet" ? (
        <p className="rounded-sm bg-notice-bg px-3 py-2 text-xs" data-notice="devnet-opening">
          {OPEN_DEVNET}
        </p>
      ) : null}
      {!credit ? <p className="text-xs">{NO_ENTRY_RULE}</p> : null}
      {CLUSTER === "devnet" ? <p className="text-xs">{RETURNS_DEVNET}</p> : null}
      {credit ? action : null}
      {!credit && q ? <p className="text-xs text-muted">{MONEY.usdSource}</p> : null}
      {/* The balance against the most the opening can take (the adversarial review, L2), as the box's own check. */}
      {wallet && balance !== null && (check?.maxTotal === null || check?.maxTotal === undefined) ? (
        <p className="text-xs text-muted">{MONEY.balance(sol4(balance))}</p>
      ) : wallet && balance !== null && check?.maxTotal !== null && check?.maxTotal !== undefined ? (
        balance >= check.maxTotal ? (
          // Coloured as good news only once the opening can go (2026-11-05): beside a disabled button it misled.
          <p className={cx("text-xs", check && readyToReview(check, draft) ? "text-st-open-fg" : "text-muted")}>
            {MONEY.balanceOk(sol4(balance))}
          </p>
        ) : (
          <p className="text-xs text-error">
            {MONEY.balanceShort(sol4(check.maxTotal, "up"), sol4(balance))}{" "}
            {CLUSTER === "devnet" ? (
              <a href={FAUCET_URL} target="_blank" rel="noreferrer" className="underline">
                {MONEY.faucet}
              </a>
            ) : null}
          </p>
        )
      ) : null}
    </Card>
  );
}
