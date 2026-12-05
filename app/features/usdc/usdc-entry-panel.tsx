/**
 * Purpose: the entry panel of a USDC campaign (Sprint 37b; V5-PROGRAM-SPEC section 5.13): YES or NO, the amount in
 *          USDC (at least the campaign's minimum entry, in units), the SDK's estimate in USDC, the Turbo when the
 *          campaign takes it, the rents in SOL, the wallet's USDC account, and "Review entry" into the same flow as a
 *          SOL entry (use-entry-flow.ts: A-3, the retry guard, the watch), whose review is usdc-review.tsx. Rendered
 *          only while the USDC switch is on (campaign-page.tsx); nothing here signs. Since 2026-11-11, on devnet only,
 *          Circle's faucet beside a wallet with no USDC account or too little for the entry (faucet.ts).
 * Version: 0.1.0 (the devnet faucet; 0.0.1, Sprint 37b)
 * Sprint:  37b (the site in USDC, switched off); USDC on devnet
 */
"use client";

import { useSideName } from "@/features/cake/answer-names";
import { useEffect, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";

import { Button } from "@/components/ui/button";
import { OperatingLevel, formatUtc } from "@/lib/brot";
import type { PageData } from "@/features/campaign-page/load";
import { PANEL } from "@/features/entry/copy";
import { EntrySheet } from "@/features/entry/entry-sheet";
import { chance, estimateEntry, perOne, type EntrySide } from "@/features/entry/estimate";
import { SidePicker } from "@/features/entry/side-picker";
import { turboOpen } from "@/features/entry/turbo";
import { useEntryFlow } from "@/features/entry/use-entry-flow";
import { useRents } from "@/features/entry/use-rents";
import { sol4 } from "@/features/entry/amount";
import { turboSurcharge } from "@brot/sdk/read";
import { USDC_ENTRY, USDC_FAUCET } from "./copy-usdc";
import { usdcFaucetUrl } from "./faucet";
import { ONE, parseUsdc, usdc2, usdcText } from "./money";
import { useUsdc } from "./use-usdc";

const safely = (f: () => ReturnType<typeof estimateEntry>) => {
  try {
    return f();
  } catch {
    return null;
  }
};

export function UsdcEntryPanel({
  data,
  sentence,
  onChange,
  onBusy,
}: {
  data: PageData;
  sentence: string;
  onChange: () => void;
  onBusy?: (busy: boolean) => void;
}) {
  const { publicKey, connected } = useWallet();
  const wallet = publicKey?.toBase58() ?? null;
  const [round, setRound] = useState(0);
  const { account, accountRead, mint } = useUsdc(data.address, true, wallet, round);
  const rents = useRents();
  const [side, setSide] = useState<EntrySide>("yes");
  const [text, setText] = useState("10");
  const sideName = useSideName();
  const [turbo, setTurbo] = useState(false);
  const flow = useEntryFlow({ campaign: data.address, wallet, onChange: () => (setRound((n) => n + 1), onChange()) });
  const busy = flow.state.step !== "idle";
  useEffect(() => onBusy?.(busy), [busy, onBusy]);

  const c = data.campaign;
  const inputs = data.metric
    ? { campaign: c, config: data.config, entry: data.mine, metric: data.metric, chain: data.chain, baker: wallet ?? undefined }
    : null;
  const amount = parseUsdc(text);
  const estimate = amount !== null && inputs ? safely(() => estimateEntry(inputs, side, amount)) : null;
  const odds = chance(c.poolYes, c.poolNo);
  const views = (["yes", "no"] as const).map((s) => {
    const one = inputs ? safely(() => estimateEntry(inputs, s, ONE.USDC)) : null;
    const alone = (s === "yes" ? c.poolNo : c.poolYes) === 0n;
    return { side: s, chance: odds ? odds[s] : null, perOne: one?.ok && !alone ? perOne(one.bps) : null, alone };
  });
  const rent = rents ? rents.join + (data.mine ? 0n : rents.entry) : null;
  const paused = data.config.operatingLevel !== OperatingLevel.Normal;
  const below = amount !== null && amount < c.minEntryLamports;
  const short = amount !== null && account !== null && account.amount < amount;
  // The faucet: a build that names devnet itself, Circle's devnet mint, the entry with its Turbo (faucet.ts).
  const due = amount === null ? null : amount + (turbo && turboOpen(c, data.config) ? turboSurcharge(amount, c.turboSurchargeBps) : 0n);
  const faucet = usdcFaucetUrl({
    ...{ cluster: process.env.NEXT_PUBLIC_CLUSTER, mint, accountRead },
    ...{ units: account?.amount ?? null, entry: due },
  });
  const error =
    text.trim() !== "" && amount === null
      ? USDC_ENTRY.notAmount
      : below
        ? USDC_ENTRY.belowMinimum(usdcText(c.minEntryLamports))
        : null;
  const facts = {
    sentence,
    campaignId: c.id.toString(),
    feeBps: c.feeBps,
    creatorShareBps: c.creatorShareBps,
    oneSidedFeeBps: c.oneSidedFeeBps,
    prizeLamports: c.prizeLamports + c.sponsorPrizeLamports,
    fromLink: false,
    firstEntry: !data.mine,
    large: null,
    persists: flow.persists,
  };
  const context = { maxAge: c.maxAge, minEntry: usdcText(c.minEntryLamports) };
  const withTurbo = turbo && turboOpen(c, data.config);
  const review = () =>
    wallet && amount !== null && flow.review({ campaign: data.address, baker: wallet, side, amount, turbo: withTurbo });
  const other = sideName(side === "yes" ? "no" : "yes");
  return (
    <section aria-labelledby="entry-title" className="panel en-panel" data-currency="usdc">
      <h2 id="entry-title" className="panel-head">
        {PANEL.title}
        <span className="hint">{PANEL.closes(formatUtc(c.entriesCloseAt))}</span>
      </h2>
      <SidePicker value={side} views={views} onChange={setSide} />
      <label className="block text-sm">
        <span className="block">{USDC_ENTRY.amount}</span>
        <span className="flex items-center gap-2">
          <input
            className="input w-full tabular-nums"
            inputMode="decimal"
            value={text}
            aria-invalid={error !== null}
            onChange={(e) => setText(e.target.value)}
          />
          <span className="unit">{USDC_ENTRY.unit}</span>
        </span>
      </label>
      <p className={error ? "text-xs text-error" : "text-xs text-muted"}>
        {error ?? USDC_ENTRY.minimum(usdcText(c.minEntryLamports))}
      </p>
      {wallet && accountRead ? (
        <p className="rr-mask text-xs text-muted">
          {account ? USDC_ENTRY.balance(usdc2(account.amount)) : USDC_ENTRY.noAccount}
          {short ? ` ${USDC_FAUCET.short}` : ""}
        </p>
      ) : null}
      {wallet && faucet ? (
        <p className="text-xs text-muted" data-testid="usdc-faucet">
          {USDC_FAUCET.note}{" "}
          <a href={faucet} target="_blank" rel="noreferrer" className="text-accent-soft underline">
            {USDC_FAUCET.link}
          </a>
        </p>
      ) : null}
      {estimate?.ok ? (
        <p className="text-sm tabular-nums">
          {estimate.mode === "onesided" ? USDC_ENTRY.alone(other) : USDC_ENTRY.ifWins(sideName(side), usdc2(estimate.returns))}
        </p>
      ) : null}
      {turboOpen(c, data.config) ? (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={turbo} onChange={(e) => setTurbo(e.target.checked)} />
          <span>Turbo</span>
        </label>
      ) : null}
      {rent !== null ? <p className="en-rent">{USDC_ENTRY.rents(sol4(rent, "up"))}</p> : null}
      <Button
        wide
        disabled={paused || !connected || amount === null || below || short || estimate?.ok !== true || busy}
        onClick={review}
      >
        {paused ? PANEL.paused : USDC_ENTRY.review}
      </Button>
      <EntrySheet
        state={flow.state}
        facts={facts}
        context={context}
        onSign={flow.sign}
        onAgain={() => (flow.state.step === "failed" && wallet ? flow.review({ ...flow.state.choice, baker: wallet }) : flow.reset())}
        onAmount={flow.reset}
        onCheck={() => (flow.state.step === "failed" && flow.state.resume ? flow.resume(flow.state.resume) : flow.reset())}
        onClose={flow.reset}
      />
    </section>
  );
}
