/**
 * Purpose: the Crumbs page at /crumbs (V5-PROGRAM-SPEC 1.0.5 §9.3; Sprint 34): the balance shown only to its owner,
 *          after the wallet signs the ledger's text (crumbs-client.ts), held in this page's memory only and gone on
 *          leaving it or changing wallets; and the wallet's entry vouchers, read from the chain (v5-reads.ts), which
 *          are spent on a campaign's page. Nothing is sent before the person clicks, and no balance is stored. A list
 *          of vouchers that could not be read says so, with "Try again" (Sprint 36 lane s36f2; use-list.ts).
 * Version: 0.2.0 (Sprint 36 lane s36f2: the vouchers' failure shown; 0.1.0, Sprint 34)
 * Sprint:  34 (the site for v5); 36
 */
"use client";

import { useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { formatUtc } from "@brot/sdk/read";
import type { CrumbsBalance } from "@brot/sdk/schemas";

import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { ApiError } from "@/lib/api-client";
import { LISTS } from "@/features/campaign-page/copy-v5";
import { ListFailed } from "@/features/campaign-page/list-failed";
import { readyList, useVoucherList } from "@/features/campaign-page/use-list";
import { CRUMBS } from "./copy";
import { readCrumbs } from "./crumbs-client";

type State =
  | { step: "idle" }
  | { step: "signing" }
  | { step: "shown"; wallet: string; balance: CrumbsBalance }
  | { step: "failed"; why: string };

const whyOf = (error: unknown) =>
  error instanceof ApiError
    ? error.code === "not_verified"
      ? CRUMBS.notVerified
      : error.code === "rate_limited"
        ? CRUMBS.busy
        : error.status === 503 || error.code === "unreachable"
          ? CRUMBS.unavailable
          : error.message || error.code
    : error instanceof Error
      ? error.message
      : String(error);

export function CrumbsPage() {
  const { publicKey, signMessage } = useWallet();
  const wallet = publicKey?.toBase58() ?? null;
  const [state, setState] = useState<State>({ step: "idle" });
  const vouchers = useVoucherList(wallet);

  async function show() {
    if (!wallet || !signMessage) return;
    setState({ step: "signing" });
    try {
      setState({ step: "shown", wallet, balance: await readCrumbs({ wallet, signMessage }) });
    } catch (error) {
      setState({ step: "failed", why: whyOf(error) });
    }
  }

  // A balance belongs to the wallet that signed for it: another wallet connected sees nothing of it.
  const shown = state.step === "shown" && state.wallet === wallet ? state.balance : null;
  const mine = readyList(vouchers.state);
  return (
    <div className="mx-auto max-w-2xl space-y-4" data-testid="crumbs-page">
      <header className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted">{CRUMBS.kicker}</p>
        <h1 className="font-display text-4xl font-bold">{CRUMBS.title}</h1>
        <p className="text-sm text-dim">{CRUMBS.lead}</p>
        <p className="text-xs text-muted" data-notice="crumbs-privacy">
          {CRUMBS.privacy}
        </p>
      </header>
      <section className="panel space-y-2">
        {!wallet ? (
          <p className="m-0 text-sm">{CRUMBS.connect}</p>
        ) : !signMessage ? (
          <p className="m-0 text-sm">{CRUMBS.noSign}</p>
        ) : shown ? (
          <div data-testid="crumbs-balance">
            <p className="m-0 font-display text-3xl font-bold tabular-nums">{CRUMBS.balance(shown.crumbs)}</p>
            <p className="m-0 text-xs text-muted">{CRUMBS.detail(shown.earned, shown.redeemed)}</p>
            {CRUMBS.pending(shown.pending) ? <p className="m-0 text-xs">{CRUMBS.pending(shown.pending)}</p> : null}
            <p className="m-0 text-xs text-muted">{CRUMBS.asOf(shown.as_of_slot)}</p>
          </div>
        ) : (
          <Button small onClick={show} disabled={state.step === "signing"}>
            {state.step === "signing" ? CRUMBS.signing : CRUMBS.show}
          </Button>
        )}
        {state.step === "failed" ? <Notice tone="warn">{CRUMBS.failed(state.why)}</Notice> : null}
      </section>
      {wallet ? (
        <section className="panel space-y-2" data-testid="vouchers">
          <h2 className="panel-head">{CRUMBS.vouchersTitle}</h2>
          <p className="m-0 text-xs text-muted">{CRUMBS.vouchersLead}</p>
          {vouchers.state?.status === "failed" ? (
            <ListFailed text={LISTS.vouchersFailed} onRetry={vouchers.retry} testId="vouchers-failed" />
          ) : mine === null ? null : mine.length === 0 ? (
            <p className="m-0 text-sm">{CRUMBS.noVouchers}</p>
          ) : (
            <ul className="m-0 list-none space-y-1 p-0 text-sm tabular-nums">
              {mine.map((v) => (
                <li key={v.address}>{CRUMBS.voucher(v.voucher.lamports, formatUtc(v.voucher.expiresAt))}</li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
    </div>
  );
}
