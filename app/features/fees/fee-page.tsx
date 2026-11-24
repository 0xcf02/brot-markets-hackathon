/**
 * Purpose: the fee page (BR-32; spec 3.10 of Sprint -1, prototype-lab/campaigns/js/screens/fees.js): what Brot keeps
 *          and what the creator gets, the worked example of P1 §1.2 with every number from the SDK's math
 *          (example.ts), the one-sided pot, the void and its opening fee, the opening's tier split, the refund policy,
 *          and rent and network fees, the Economic Viability Rule's refund included. Drawn on the server; no script
 *          runs here. The example's rates are passed to its words, never written in them.
 * Version: 0.1.5 (Sprint 46: the void's outside causes by P-1's switch; 0.1.4, Sprint 37b: the USDC line, shown with its switch on; 0.1.3, Sprint 34: the example's rates passed in; 0.1.2, Sprint 19: the opening links the creation box)
 * Sprint:  13 (site: ranking, notices and copy); 19; 34; 46
 */
import Link from "next/link";
import type { ReactNode } from "react";

import { Card } from "@/components/ui/card";
import { FEES } from "./copy";
import { UsdcFeeNote } from "../usdc/usdc-fee-note";
import { VoidOutsideLine } from "./void-outside-line";
import { EXAMPLE, oneSidedExample, perOne, RATES, solText, splitExamples } from "./example";

const sol = (lamports: bigint) => `${solText(lamports)} SOL`;

const Box = ({ title, children }: { title: string; children: ReactNode }) => (
  <Card as="section" className="space-y-3 p-4">
    <h2 className="panel-head">{title}</h2>
    {children}
  </Card>
);

const List = ({ items }: { items: readonly string[] }) => (
  <ul className="m-0 list-disc space-y-1.5 pl-5 text-sm">
    {items.map((text) => (
      <li key={text}>{text}</li>
    ))}
  </ul>
);

const Rows = ({ rows }: { rows: [string, string, boolean?][] }) => (
  <dl className="m-0 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 text-sm">
    {rows.map(([label, value, total]) => (
      <div key={label} className={`contents ${total ? "font-bold" : ""}`}>
        <dt className={total ? "text-ink" : "text-muted"}>{label}</dt>
        <dd className="m-0 text-right tabular-nums">{value}</dd>
      </div>
    ))}
  </dl>
);

function Example() {
  const { noPrize, withPrize, house } = splitExamples();
  return (
    <Card as="section" aria-labelledby="fees-example" className="space-y-3 p-4" data-perch="fees-example">
      <h2 id="fees-example" className="t-section">
        {FEES.exampleTitle}
      </h2>
      <p className="m-0 text-sm">{FEES.exampleIntro(RATES.feeBps, RATES.creatorShareBps)}</p>
      <Rows
        rows={[
          [FEES.rows.yes, sol(EXAMPLE.yes)],
          [FEES.rows.no, sol(EXAMPLE.no)],
          [FEES.rows.fee(RATES.feeBps), `−${sol(noPrize.fee)}`],
          [FEES.rows.creator(RATES.creatorShareBps, solText(EXAMPLE.yes + EXAMPLE.no)), `−${sol(noPrize.creator)}`],
          [FEES.rows.winners, sol(noPrize.winners), true],
          [FEES.rows.perOne, FEES.perOne(perOne(noPrize.perOneMilli)), true],
        ]}
      />
      <p className="m-0 text-sm">
        {FEES.withPrize(solText(withPrize.prize), solText(withPrize.winners), perOne(withPrize.perOneMilli))}
      </p>
      <p className="m-0 text-xs text-muted">{FEES.prizeSize}</p>
      <p className="m-0 text-sm">
        {FEES.house(RATES.houseShareBps, solText(house.winners), perOne(house.perOneMilli))}
      </p>
      <p className="m-0 text-xs text-muted">{FEES.exampleNote}</p>
    </Card>
  );
}

function OneSided() {
  const rows = oneSidedExample();
  const kept = rows.reduce((sum, r) => sum + r.fee, 0n);
  return (
    <Box title={FEES.oneSidedTitle}>
      <p className="m-0 text-sm">{FEES.oneSidedIntro(RATES.oneSidedFeeBps)}</p>
      <Rows
        rows={rows.map((r): [string, string] => [
          `${r.name}, ${sol(r.amount)}${r.first ? `, ${FEES.first}` : ""}`,
          FEES.oneSidedRow(solText(r.payout), r.fee > 0n ? solText(r.fee) : null),
        ])}
      />
      <p className="m-0 text-xs text-muted">{FEES.oneSidedNote(solText(kept))}</p>
      <p className="m-0 text-xs text-muted">{FEES.tooSmall}</p>
    </Box>
  );
}

export function FeePage() {
  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <p className="t-kicker">{FEES.kicker}</p>
        <h1 className="t-title">{FEES.title}</h1>
        <p className="m-0 max-w-3xl text-sm text-muted">{FEES.lead}</p>
      </header>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Box title={FEES.keepsTitle}>
          <List items={FEES.keeps} />
        </Box>
        <Box title={FEES.creatorTitle}>
          <List items={FEES.creator} />
        </Box>
      </div>
      <Example />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <OneSided />
        <Box title={FEES.voidTitle}>
          <p className="m-0 text-sm">{FEES.voidText}</p>
          <ul className="m-0 list-disc space-y-1.5 pl-5 text-sm">
            <li>{FEES.voidHouse}</li>
            {/* Sprint 46: today's words, or P-1's while its switch is on (read in the browser from the config). */}
            <VoidOutsideLine />
            <li>{FEES.voidEmpty}</li>
          </ul>
        </Box>
      </div>
      <Box title={FEES.openingTitle}>
        <p className="m-0 text-sm">{FEES.opening}</p>
        <p className="m-0 text-sm">{FEES.openingMax}</p>
        <p className="m-0 text-sm">{FEES.openingRent}</p>
        <p className="m-0 text-sm">{FEES.openingFree}</p>
        <UsdcFeeNote />
        <p className="m-0 text-xs text-muted">
          {FEES.openingSite}{" "}
          <Link href="/open" className="underline">
            {FEES.openingLink}
          </Link>
        </p>
      </Box>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Box title={FEES.refundTitle}>
          <List items={FEES.refunds} />
        </Box>
        <Box title={FEES.costsTitle}>
          <List items={FEES.costs} />
        </Box>
      </div>
    </div>
  );
}
