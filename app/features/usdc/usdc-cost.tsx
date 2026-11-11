/**
 * Purpose: the creation box's cost for a USDC opening (Sprint 37b; V5-PROGRAM-SPEC section 5.13): the tier's price in
 *          USDC with no price read, its prize and opening fee, then what leaves the wallet in SOL (the rents of the
 *          campaign, its vaults with its token account, and its question marker, back at close, and the network fee).
 *          The box's own check prices it (check.ts, `usdcQuote`); the program charges it.
 * Version: 0.0.1
 * Sprint:  37b (the site in USDC, switched off)
 */
import type { BoxCheck } from "@/features/open-campaign/check";
import { MONEY } from "@/features/open-campaign/copy-money";
import { exactSol, NETWORK_FEE } from "@/features/open-campaign/quote";
import type { BoxWorld } from "@/features/open-campaign/reads";
import { USDC_OPEN } from "./copy-usdc";
import { usdcText } from "./money";

const Row = ({ label, value, note }: { label: string; value: string; note?: string }) => (
  <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 border-t border-line py-1.5 text-sm">
    <dt>
      {label}
      {note ? <small className="block text-xs font-normal text-muted">{note}</small> : null}
    </dt>
    <dd className="text-right tabular-nums">{value}</dd>
  </div>
);

export function UsdcCost({ check, world }: { check: BoxCheck | null; world: BoxWorld | null }) {
  const q = check?.quote ?? null;
  const rent = world ? world.rents.campaign + world.rents.vault + world.rents.question + (world.rents.tokenVault ?? 0n) : null;
  const pct = (part: bigint) => (q && q.paid > 0n ? `${(Number((part * 10_000n) / q.paid) / 100).toFixed(0)}%` : "");
  return (
    <>
      {q ? (
        <p className="text-sm" data-testid="charge-line">
          <b className="block font-display text-3xl tabular-nums">{USDC_OPEN.charge(usdcText(q.paid))}</b>
          <span className="text-xs text-muted">{USDC_OPEN.chargeNote(q.openingUsd.toString())}</span>
        </p>
      ) : null}
      <dl data-testid="money" data-currency="usdc">
        {q ? (
          <>
            <Row label={USDC_OPEN.prize(pct(q.prize))} value={USDC_OPEN.charge(usdcText(q.prize))} />
            <Row label={USDC_OPEN.fee(pct(q.fee))} value={USDC_OPEN.charge(usdcText(q.fee))} />
          </>
        ) : (
          <Row label={MONEY.opening} value={MONEY.notPriced} />
        )}
        {rent !== null ? <Row label={MONEY.rent} note={USDC_OPEN.rentNote} value={`${exactSol(rent)} SOL`} /> : null}
        <Row label={MONEY.network} value={`≈ ${exactSol(NETWORK_FEE)} SOL`} />
        {check?.total !== null && check?.total !== undefined && q ? (
          <Row label={MONEY.total} value={`≈ ${exactSol(check.total)} SOL + ${usdcText(q.paid)} USDC`} />
        ) : null}
      </dl>
    </>
  );
}
