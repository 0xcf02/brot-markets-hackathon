/**
 * Purpose: section 4 of the creation box, "Cost" (spec 3.12; TP §3.4.10, §3.4.16; P-3): the tier (tier-cards.tsx,
 *          priced and split by the config's tier table), the charge at Pyth's SOL/USD price minus its confidence
 *          band with its publish time, the money table in exact lamports (the prize, the opening fee, `max_lamports`,
 *          the rent of the three new accounts returned at close, the network fee, the total now and at most), what a
 *          campaign with no entry keeps, and the wallet's balance against the most the opening can take. Priced from
 *          the tier alone, "not priced yet" until the SOL/USD price allows it; a Levain credit opens it free, with a
 *          prize of 0 unless the creator adds one. The box's own stops and the fees on entries are said once, elsewhere.
 *          Since Sprint 34 the three tier cards replace the amount, an opening with a Levain credit is free (its sheet
 *          here), and no team-key variant is left. Since the founder's redesign (2026-11-12) each line is a label and an
 *          amount, its note in the label's "i", and the devnet notices are one line with their whole words in its "i".
 * Version: 0.4.0 (the redesign; 0.3.1, Sprint 37b: the currency, a co-creator, the USDC cost; 0.3.0, Sprint 34)
 * Sprint:  19 (site: open a campaign); outside the roadmap, 2026-11-12
 */
"use client";

import { useId, type ReactNode } from "react";

import { Card } from "@/components/ui/card";
import { cx } from "@/components/ui/cx";
import { InfoTip } from "@/components/ui/info-tip";
import { SHORT } from "./copy-short";
import { MoneyRow } from "./money-row";
import { formatUtc } from "@/lib/brot";
import { CLUSTER } from "@/lib/config";
import { FAUCET_URL } from "@/features/wallet/wallet-state";
import { sol4 } from "../entry/amount";
import { issuesAt, readyToReview, type BoxCheck } from "./check";
import { BOX, PREVIEW } from "./copy";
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

const Row = MoneyRow;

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
          <dl data-testid="money">
            {q && split && !credit ? (
              <Row
                label={SHORT.opening(split.total)}
                note={`${MONEY.charge(split.total, exactSol(q.paid), usdText(q.price, q.exponent), formatUtc(q.publishTime))}. ${MONEY.usdSource}`}
                testId="charge-line"
              >
                {exactSol(q.paid)} SOL
              </Row>
            ) : null}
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
                aside={q && !credit && check.maxTotal !== null ? MONEY.atMost(exactSol(check.maxTotal)) : undefined}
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
      {/* The redesign (2026-11-12): the notices said by the price in one line, their whole words in its "i"; the
          review sheet says each in full before signing (registry-open.ts). */}
      {CLUSTER === "devnet" ? (
        <p className="flex items-center gap-1.5 text-xs text-muted" data-notice="devnet-opening">
          {SHORT.devnet}
          <InfoTip label={SHORT.about(SHORT.devnetTip)}>
            {OPEN_DEVNET} {!credit ? `${NO_ENTRY_RULE} ` : null}
            {RETURNS_DEVNET}
          </InfoTip>
        </p>
      ) : !credit ? (
        <p className="flex items-center gap-1.5 text-xs text-muted">
          {SHORT.rule.noEntry}
          <InfoTip label={SHORT.about(PREVIEW.labels.noEntry)}>{NO_ENTRY_RULE}</InfoTip>
        </p>
      ) : null}
      {credit ? action : null}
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
