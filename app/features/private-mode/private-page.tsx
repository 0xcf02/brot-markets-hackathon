/**
 * Purpose: /private, the anonymous mode (Privacy Week, 2026-10-20): open the campaign wallet with one signature of
 *          the main wallet, fund it through Cloak, use it on Brot like any wallet, and leave through Cloak or as
 *          shielded ZEC (zcash-step.tsx). What stays hidden, from whom, and the limits are said before any step. The
 *          only page that loads Cloak.
 * Version: 0.2.0
 * Sprint:  Privacy Week (Superteam Brasil), outside the roadmap
 */
"use client";

import { useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { EyeOff } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, TextInput } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { parseSol, solText } from "@/features/entry/amount";
import { useWalletPicker } from "@/features/wallet/wallet-picker";
import { PRIVATE } from "./copy";
import { MAX_SHIELD_LAMPORTS, MIN_SHIELD_LAMPORTS, estimateExitFee } from "./keys";
import { Step, Text } from "./step";
import { usePrivateMode } from "./use-private-mode";
import { ZcashStep } from "./zcash-step";

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function PrivatePage() {
  const mode = usePrivateMode();
  const { disconnect } = useWallet();
  const picker = useWalletPicker();
  const [amount, setAmount] = useState("0.05");
  const [destination, setDestination] = useState("");

  const lamports = parseSol(amount);
  const amountOk = lamports !== null && lamports >= MIN_SHIELD_LAMPORTS && lamports <= MAX_SHIELD_LAMPORTS;
  const fee = amountOk ? estimateExitFee(lamports) : null;

  const switchToAnonymous = async () => {
    await disconnect();
    picker.open();
  };

  return (
    <div className="space-y-4">
      <header className="space-y-2">
        <h1 className="t-title inline-flex items-center gap-2">
          <EyeOff className="size-6" aria-hidden="true" /> {PRIVATE.title}
        </h1>
        <Text>{PRIVATE.lead}</Text>
        <ul className="m-0 list-disc space-y-1 pl-5 text-sm">
          {PRIVATE.hidden.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <Notice tone="warn">{PRIVATE.mainnet}</Notice>
      </header>

      {mode.error ? <Notice tone="danger">{mode.error}</Notice> : null}

      <Step title={PRIVATE.open.title}>
        {mode.session && mode.campaign ? (
          <>
            <Text>
              {PRIVATE.open.wallet(mode.session.index)}: <code className="break-all">{mode.campaign}</code>
            </Text>
            <p className="m-0 text-xs text-muted">{PRIVATE.open.oneEach}</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={mode.another}>
                {PRIVATE.open.another}
              </Button>
              <Button variant="quiet" onClick={() => void mode.close()}>
                {PRIVATE.open.close}
              </Button>
            </div>
          </>
        ) : mode.main ? (
          <Button onClick={() => void mode.open()} disabled={mode.busy !== null}>
            {mode.busy === "open" ? PRIVATE.open.signing : PRIVATE.open.sign}
          </Button>
        ) : (
          <>
            <Text>{PRIVATE.open.needMain}</Text>
            <Button variant="secondary" onClick={picker.open}>
              Connect
            </Button>
          </>
        )}
      </Step>

      {mode.session ? (
        <>
          <Step title={PRIVATE.fund.title}>
            <Field
              label={PRIVATE.fund.amount}
              help={
                amountOk && fee !== null
                  ? PRIVATE.fund.fee(solText(fee), solText(lamports - fee))
                  : PRIVATE.invalidAmount
              }
            >
              {({ id, describedBy }) => (
                <TextInput
                  id={id}
                  aria-describedby={describedBy}
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              )}
            </Field>
            <div className="flex flex-wrap gap-2">
              <Button
                onClick={() => lamports !== null && void mode.shield(lamports)}
                disabled={!amountOk || !mode.main || mode.busy !== null}
              >
                {mode.busy === "shield" ? PRIVATE.fund.shielding : PRIVATE.fund.shield}
              </Button>
              <Button variant="secondary" onClick={() => void mode.find()} disabled={mode.busy !== null}>
                {mode.busy === "find" ? PRIVATE.fund.finding : PRIVATE.fund.find}
              </Button>
            </div>
            <p className="m-0 text-xs text-muted">{PRIVATE.fund.wait}</p>
            {mode.notes?.length === 0 ? <Text>{PRIVATE.fund.none}</Text> : null}
            {mode.notes?.map((note) => (
              <Button
                key={`${note.index}-${note.amount}`}
                variant="secondary"
                onClick={() => void mode.payOut(note)}
                disabled={!mode.main || mode.busy !== null}
              >
                {mode.busy === "payout" ? PRIVATE.fund.paying : PRIVATE.fund.payOut(solText(note.amount))}
              </Button>
            ))}
          </Step>

          <Step title={PRIVATE.use.title}>
            <Text>{PRIVATE.use.body}</Text>
            {mode.anonymous ? (
              <Notice>{PRIVATE.use.connected}</Notice>
            ) : (
              <Button variant="secondary" onClick={() => void switchToAnonymous()}>
                {PRIVATE.use.connect}
              </Button>
            )}
          </Step>

          <Step title={PRIVATE.exit.title}>
            <Text>{PRIVATE.exit.body}</Text>
            {mode.balance !== null ? <Text>{PRIVATE.exit.balance(solText(mode.balance))}</Text> : null}
            <Field
              label={PRIVATE.exit.destination}
              error={destination && !BASE58.test(destination) ? PRIVATE.invalidAddress : undefined}
            >
              {({ id, describedBy }) => (
                <TextInput
                  id={id}
                  aria-describedby={describedBy}
                  value={destination}
                  onChange={(e) => setDestination(e.target.value.trim())}
                />
              )}
            </Field>
            <Button
              onClick={() => void mode.exit(destination)}
              disabled={!BASE58.test(destination) || mode.busy !== null}
            >
              {mode.busy === "exit" ? PRIVATE.exit.leaving : PRIVATE.exit.leave}
            </Button>
          </Step>

          <ZcashStep
            key={mode.campaign ?? "none"}
            session={mode.session}
            campaign={mode.campaign}
            disabled={mode.busy !== null}
            onMoved={mode.refreshBalance}
          />
        </>
      ) : null}

      {mode.landed.length ? (
        <Card as="section" className="space-y-2 p-4">
          {mode.landed.map(({ label, signature }) => (
            <p key={signature} className="m-0 text-sm">
              <a className="underline" href={`https://solscan.io/tx/${signature}`} target="_blank" rel="noreferrer">
                {PRIVATE.tx(label)}
              </a>
            </p>
          ))}
        </Card>
      ) : null}
    </div>
  );
}
