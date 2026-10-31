/**
 * Purpose: the creator's side of a co-created opening in the creation box (path B; Sprint 37b), in place of "Review and
 *          sign" while the draft names a co-creator: 1, the co-signing slot (the creator's durable nonce) created, or
 *          renewed so that any opening prepared before can no longer be signed; 2, the opening prepared on it (A-3:
 *          the SDK's checks, the summary of the very bytes, the simulation), signed by the creator's wallet alone, and
 *          its link copied to the clipboard, never put on the page nor sent to a server. The KOL signs it at
 *          /open/cosign. Shown only while the CO_CREATORS switch is on (the box hides the co-creator fields otherwise).
 * Version: 0.0.1
 * Sprint:  37b (the co-creator opening, switched off)
 */
"use client";

import { useCallback, useEffect, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { VersionedMessage, VersionedTransaction } from "@solana/web3.js";
import { assertDeploy, rentExemptMinimum, type GlobalConfig } from "@brot/sdk/read";
import { NONCE_ACCOUNT_LEN, randomCampaignId } from "@brot/sdk/tx";

import { Button } from "@/components/ui/button";
import { BASE_PATH } from "@/lib/base-path";
import { BUILT_FOR } from "@/lib/deploy";
import { rpc } from "@/lib/rpc";
import { ActSheet } from "@/features/act/act-sheet";
import type { BoxCheck } from "@/features/open-campaign/check";
import { MARGIN_BPS } from "@/features/open-campaign/quote";
import { FEED_CLUSTER } from "@/features/open-campaign/reads";
import { exactSol } from "@/features/open-campaign/quote";
import { CO_FLOW } from "./copy-co-creator";
import { prepareCoOpening, prepareNonceAct, readCoNonce, type CoNonce, type NonceAct } from "./cosign-acts";
import { cosignLink, sameBytes } from "./cosign-link";
import { coCreatorsOn } from "@/features/usdc/switches";
import type { ReadyOpening } from "@/features/open-campaign/submit";

type Step = { kind: "idle" } | { kind: "busy" } | { kind: "signed" } | { kind: "failed"; why: string };

export function CosignPanel(p: { check: BoxCheck | null; ready: boolean; config: GlobalConfig | null }) {
  // Gated by the switch itself, not only by the draft (red team 7, coordinator 5): nothing here while CO_CREATORS is off.
  return coCreatorsOn(p.config) ? <Panel check={p.check} ready={p.ready} /> : null;
}

function Panel({ check, ready: boxReady }: { check: BoxCheck | null; ready: boolean }) {
  const { publicKey, signTransaction } = useWallet();
  const wallet = publicKey?.toBase58() ?? null;
  const [nonce, setNonce] = useState<CoNonce | null>(null);
  const [renewed, setRenewed] = useState(false);
  const [step, setStep] = useState<Step>({ kind: "idle" });
  const [ready, setReady] = useState<ReadyOpening | null>(null);
  const [copied, setCopied] = useState(false);
  // The link lives in this page's memory only, for "Copy the link" again: never on screen, never stored.
  const [link, setLink] = useState<string | null>(null);
  const [rent, setRent] = useState<bigint | null>(null);
  const refresh = useCallback(() => {
    if (!wallet) return;
    readCoNonce(rpc, wallet).then(setNonce, () => setNonce(null));
    rentExemptMinimum(rpc, NONCE_ACCOUNT_LEN).then(setRent, () => setRent(null));
  }, [wallet]);
  useEffect(refresh, [refresh]);
  if (!wallet) return null;
  const act = (kind: NonceAct, label: string, after: () => void) => (
    <ActSheet
      label={label}
      tone="secondary"
      onSent={() => (after(), refresh())}
      prepare={(signer) => prepareNonceAct({ rpc, wallet: signer, act: kind, deploySlot: BUILT_FOR })}
    />
  );
  const copy = (text: string) => navigator.clipboard.writeText(text).then(() => setCopied(true), () => setCopied(false));
  // First the opening is prepared and its summary shown; only then may the wallet sign those exact bytes.
  const prepare = async () => {
    if (!check?.choice) return;
    setStep({ kind: "busy" });
    setCopied(false);
    setLink(null);
    setReady(null);
    try {
      const prepared = await prepareCoOpening({
        ...{ rpc, creator: wallet, choice: check.choice, id: randomCampaignId(), deploySlot: BUILT_FOR },
        ...{ marginBps: MARGIN_BPS, feeds: FEED_CLUSTER },
      });
      if (prepared.ok) return (setReady(prepared), setStep({ kind: "idle" }));
      const why =
        prepared.stage === "check"
          ? prepared.check.refusal.errorName
          : prepared.stage === "funds"
            ? prepared.funds.problem
            : (prepared.simulation.errorName ?? "simulation");
      setStep({ kind: "failed", why });
    } catch (error) {
      setStep({ kind: "failed", why: error instanceof Error ? error.message : String(error) });
    }
  };
  const sign = async () => {
    if (!ready || !signTransaction) return;
    setStep({ kind: "busy" });
    try {
      const bytes = new Uint8Array(ready.transaction.messageBytes);
      if (BUILT_FOR === null) return setStep({ kind: "failed", why: CO_FLOW.noDeploy });
      await assertDeploy(rpc, BUILT_FOR); // A-8 again, right before the wallet (DA-04)
      const signed = await signTransaction(new VersionedTransaction(VersionedMessage.deserialize(bytes)));
      // The wallet must hand back the very bytes the summary described (red team 6, DA-03).
      if (!sameBytes(signed.message.serialize(), bytes)) return setStep({ kind: "failed", why: CO_FLOW.walletChanged });
      const made = cosignLink(window.location.origin, BASE_PATH, signed.serialize());
      setLink(made);
      await copy(made);
      setRenewed(false); // the next opening renews the slot first, which cancels this link
      setReady(null);
      setStep({ kind: "signed" });
    } catch (error) {
      setStep({ kind: "failed", why: error instanceof Error ? error.message : String(error) });
    }
  };
  const held = nonce?.state && nonce.lamports > 0n ? exactSol(nonce.lamports) : null;
  return (
    <div className="space-y-3 border-t border-line p-4 text-sm" data-testid="cosign-panel">
      <p className="m-0">{CO_FLOW.step1}</p>
      {nonce?.state ? <p className="m-0 text-xs text-warn">{CO_FLOW.live}</p> : null}
      {nonce && !nonce.state && rent !== null ? act("create", CO_FLOW.create(exactSol(rent)), () => setRenewed(true)) : null}
      {nonce?.state && !renewed ? act("advance", CO_FLOW.advance, () => setRenewed(true)) : null}
      <p className="m-0">{CO_FLOW.step2}</p>
      <Button wide disabled={!renewed || !boxReady || step.kind === "busy"} onClick={() => void prepare()}>
        {CO_FLOW.prepare}
      </Button>
      {ready ? (
        <>
          <pre className="rr-block max-h-40 overflow-auto whitespace-pre-wrap text-[11px]">{ready.summary.lines.join("\n")}</pre>
          <Button wide disabled={step.kind === "busy"} onClick={() => void sign()}>
            {CO_FLOW.sign}
          </Button>
        </>
      ) : null}
      {step.kind === "signed" ? (
        <p className="m-0" role="status">
          {copied ? `${CO_FLOW.link} ${CO_FLOW.copied}.` : CO_FLOW.link} {CO_FLOW.waiting}
        </p>
      ) : null}
      {step.kind === "signed" && link ? (
        <Button variant="secondary" onClick={() => void copy(link)}>
          {CO_FLOW.copy}
        </Button>
      ) : null}
      {step.kind === "failed" ? <p className="m-0 text-error">{step.why}</p> : null}
      {held ? act("close", CO_FLOW.close(held), () => setRenewed(false)) : null}
    </div>
  );
}
