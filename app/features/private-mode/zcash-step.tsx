/**
 * Purpose: step 5 of /private, the Zcash exit: the baker's shielded address (u1…, a t-address refused), 1Click's
 *          quote for the campaign wallet's whole mainnet balance, the transfer, and the swap followed to its Zcash
 *          transaction. What 1Click sees is said before the first click.
 * Version: 0.1.0
 * Sprint:  Privacy Week (Superteam Brasil), outside the roadmap
 */
"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Field, TextInput } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { solText } from "@/features/entry/amount";
import { PRIVATE } from "./copy";
import { checkUnifiedAddress } from "./one-click";
import type { AnonymousSession } from "./session";
import { Step, Text } from "./step";
import { useZcashExit } from "./use-zcash-exit";

const usd = (value: string) => Number(value).toFixed(2);

function addressProblem(value: string) {
  if (!value) return undefined;
  try {
    checkUnifiedAddress(value);
    return undefined;
  } catch (problem) {
    return problem instanceof Error ? problem.message : String(problem);
  }
}

type Props = { session: AnonymousSession | null; campaign: string | null; disabled: boolean; onMoved: () => void };

export function ZcashStep({ session, campaign, disabled, onMoved }: Props) {
  const z = useZcashExit(session, campaign, onMoved);
  const [address, setAddress] = useState("");
  const problem = addressProblem(address);
  const idle = !disabled && z.busy === null;
  const copy = PRIVATE.zcash;

  return (
    <Step title={copy.title}>
      <Text>{copy.body}</Text>
      <ul className="m-0 list-disc space-y-1 pl-5 text-sm">
        {copy.hidden.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <Field label={copy.address} help={copy.addressHelp} error={problem}>
        {({ id, describedBy }) => (
          <TextInput
            id={id}
            aria-describedby={describedBy}
            value={address}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => setAddress(e.target.value.trim())}
            disabled={z.deposit !== null}
          />
        )}
      </Field>
      {z.deposit ? null : (
        <Button variant="secondary" onClick={() => void z.getQuote(address)} disabled={!address || !!problem || !idle}>
          {z.busy === "quote" ? copy.quoting : copy.quote}
        </Button>
      )}
      {z.quote ? (
        <Text>
          {copy.quoted(
            solText(z.quote.amountIn),
            usd(z.quote.amountInUsd),
            z.quote.amountOutFormatted,
            usd(z.quote.amountOutUsd),
            z.quote.timeEstimate,
          )}
        </Text>
      ) : null}
      {z.quote && !z.deposit ? (
        <Button onClick={() => void z.send()} disabled={!idle}>
          {z.busy === "send" ? copy.sending : copy.send(solText(z.quote.amountIn))}
        </Button>
      ) : null}
      {z.deposit ? (
        <>
          <Notice tone={z.state === "REFUNDED" || z.state === "FAILED" ? "warn" : "info"}>
            {z.state ? copy.states[z.state] : copy.sent}
          </Notice>
          <p className="m-0 text-xs text-muted">{copy.sent}</p>
          <p className="m-0 text-sm">
            <a className="underline" href={`https://solscan.io/tx/${z.deposit}`} target="_blank" rel="noreferrer">
              {copy.deposit}
            </a>
          </p>
          {z.zcash.map(({ hash, explorerUrl }) => (
            <p key={hash} className="m-0 text-sm">
              <a className="underline break-all" href={explorerUrl} target="_blank" rel="noreferrer">
                {copy.zcashTx}: {hash}
              </a>
            </p>
          ))}
        </>
      ) : null}
      {z.error ? <Notice tone="danger">{z.error}</Notice> : null}
    </Step>
  );
}
