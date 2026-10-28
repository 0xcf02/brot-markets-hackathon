/**
 * Purpose: one site act from its check to the wallet (Sprint 34): "Prepare" runs the caller's preparation (its check
 *          in the program's words, then site-act.ts or an SDK preparation of its own: A-8, the SDK's builder, the
 *          summary of the very bytes, the simulation); only a trusted summary and a passing simulation enable "Sign
 *          with the wallet", which hands those bytes to the connected wallet (`sendTransaction`). The sheet shows what
 *          the wallet will sign and the most it can take, and says plainly when nothing was sent. Used by the cancel,
 *          the credit opening, the added prize and the voucher entry.
 * Version: 0.1.0
 * Sprint:  34 (the site for v5)
 */
"use client";

import { useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { ProgramUpgraded } from "@brot/sdk/read";

import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { ACT } from "./copy";
import { NoDeployKnown, walletTransactionOf, type PreparedAct } from "./site-act";

type State =
  | { step: "idle" }
  | { step: "busy"; what: "preparing" | "signing" }
  | { step: "ready"; ready: PreparedAct }
  | { step: "sent"; signature: string }
  | { step: "failed"; why: string };

/** A preparation: the act ready for the sheet, or why nothing was built, in words. */
export type Preparation = (wallet: string) => Promise<PreparedAct | string>;

export const whyOf = (error: unknown): string =>
  error instanceof NoDeployKnown
    ? ACT.noDeploy
    : error instanceof ProgramUpgraded
      ? ACT.upgraded
      : error instanceof Error
        ? error.message
        : "the cluster did not answer";

export function ActSheet(props: {
  /** The button that starts it, e.g. "Cancel this campaign". */
  label: string;
  prepare: Preparation;
  /** Called once the wallet sent it: the page reads the chain again. */
  onSent?: (signature: string) => void;
  tone?: "primary" | "secondary";
  disabled?: boolean;
}) {
  const { publicKey, sendTransaction } = useWallet();
  const { connection } = useConnection();
  const [state, setState] = useState<State>({ step: "idle" });
  const wallet = publicKey?.toBase58() ?? null;

  async function prepare() {
    if (!wallet) return setState({ step: "failed", why: ACT.noWallet });
    setState({ step: "busy", what: "preparing" });
    try {
      const ready = await props.prepare(wallet);
      setState(typeof ready === "string" ? { step: "failed", why: ready } : { step: "ready", ready });
    } catch (error) {
      setState({ step: "failed", why: whyOf(error) });
    }
  }

  async function sign(ready: PreparedAct) {
    if (!ready.ok) return;
    setState({ step: "busy", what: "signing" });
    try {
      const signature = await sendTransaction(walletTransactionOf(ready), connection, {
        preflightCommitment: "confirmed",
      });
      setState({ step: "sent", signature });
      props.onSent?.(signature);
    } catch (error) {
      setState({ step: "failed", why: whyOf(error) });
    }
  }

  return (
    <div className="space-y-2" aria-live="polite">
      {state.step === "ready" ? (
        <div className="space-y-2" data-testid="act-ready">
          <p className="m-0 text-xs text-muted">{ACT.summary}</p>
          <ul className="m-0 list-disc pl-5 text-xs">
            {state.ready.lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <p className="m-0 text-xs text-muted">{ACT.atMost(state.ready.lamportsAtMost)}</p>
          <Notice tone={state.ready.ok ? "info" : "danger"}>
            {state.ready.ok
              ? ACT.accepted
              : state.ready.trusted
                ? ACT.refused(state.ready.simulation.error ?? "")
                : ACT.untrusted}
          </Notice>
          <div className="flex flex-wrap gap-2">
            <Button small onClick={() => sign(state.ready)} disabled={!state.ready.ok}>
              {ACT.sign}
            </Button>
            <Button small variant="secondary" onClick={() => setState({ step: "idle" })}>
              {ACT.close}
            </Button>
          </div>
        </div>
      ) : (
        <Button
          small
          variant={props.tone === "secondary" ? "secondary" : "primary"}
          onClick={prepare}
          disabled={state.step === "busy" || props.disabled}
        >
          {state.step === "busy" ? (state.what === "preparing" ? ACT.preparing : ACT.signing) : props.label}
        </Button>
      )}
      {state.step === "failed" ? <Notice tone="danger">{ACT.failed(state.why)}</Notice> : null}
      {state.step === "sent" ? <Notice tone="info">{ACT.sent(state.signature)}</Notice> : null}
    </div>
  );
}
