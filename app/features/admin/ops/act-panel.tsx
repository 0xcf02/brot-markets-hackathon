/**
 * Purpose: one on-chain act of a v5 page, from preparation to the wallet (Sprint 33): who signs it on this cluster
 *          (ops/roles.ts), the connected wallet refused at once when it holds none of the act's powers (a team key for
 *          credits above all), then "Prepare" builds the act with the SDK for that signer, summarizes the very bytes
 *          and simulates them (ops/chain-act.ts); only a trusted summary and a passing simulation enable "Sign and
 *          send", which hands those bytes to the wallet (on mainnet, the role's Ledger [REC]). An act the multisig votes
 *          on is prepared as a proposal instead: its instruction as JSON to copy into Squads, simulated with the
 *          authority, never signed here. The page never holds a key and never sends anything but through the wallet.
 * Version: 0.1.0
 * Sprint:  33 (the team panel for v5)
 */
"use client";

import { useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import type { Instruction } from "@solana/kit";
import type { GlobalConfig } from "@brot/sdk/read";

import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { CopyButton } from "@/features/campaign-page/copy-button";
import { CLUSTER } from "@/lib/config";
import { rpc } from "@/lib/rpc";
import { prepareAct, proposalOf, walletTransaction, type PreparedAct, type PreparedProposal } from "./chain-act";
import { clusterOf, refusalOf, signingOf, type Act } from "./roles";

type State =
  | { step: "idle" }
  | { step: "busy" }
  | { step: "act"; ready: PreparedAct }
  | { step: "proposal"; ready: PreparedProposal }
  | { step: "sent"; signature: string }
  | { step: "failed"; why: string };

const messageOf = (e: unknown) => (e instanceof Error ? e.message : "The cluster did not answer");

export function ActPanel(props: {
  act: Act;
  config: GlobalConfig;
  label: string;
  /** Builds the act with `signer` (an address) in its signer slot; null when the form is not complete. */
  build: ((signer: string) => Promise<Instruction>) | null;
  /** A check of the inputs before anything is built, in words; null when they hold. */
  blocked?: string | null;
}) {
  const { publicKey, sendTransaction } = useWallet();
  const { connection } = useConnection();
  const [state, setState] = useState<State>({ step: "idle" });
  const cluster = clusterOf(CLUSTER);
  const signing = signingOf(props.act, props.config, cluster);
  const wallet = publicKey?.toBase58() ?? null;
  const refused = refusalOf(props.act, wallet, props.config, cluster);
  const blocked = props.blocked ?? (props.build === null ? "Fill in the form first" : null);

  async function prepare() {
    if (!props.build || blocked) return;
    setState({ step: "busy" });
    try {
      if (signing.by === "proposal") {
        const ix = await props.build(signing.authority);
        setState({ step: "proposal", ready: await proposalOf(rpc, ix, signing.authority) });
      } else if (wallet) setState({ step: "act", ready: await prepareAct(rpc, await props.build(wallet), wallet) });
    } catch (error) {
      setState({ step: "failed", why: messageOf(error) });
    }
  }

  async function sign(ready: PreparedAct) {
    setState({ step: "busy" });
    try {
      const signature = await sendTransaction(walletTransaction(ready), connection, {
        preflightCommitment: "confirmed",
      });
      setState({ step: "sent", signature });
    } catch (error) {
      setState({ step: "failed", why: messageOf(error) });
    }
  }

  const proposal = signing.by === "proposal";
  return (
    <div className="space-y-2" aria-live="polite">
      {proposal ? (
        <p className="m-0 text-xs text-muted">
          Voted on by the multisig: this prepares a Squads proposal, nothing is signed here.
        </p>
      ) : refused ? (
        <Notice tone="warn">{refused}</Notice>
      ) : null}
      {blocked && props.build !== null ? <Notice tone="warn">{blocked}</Notice> : null}
      <Button
        small
        onClick={prepare}
        disabled={state.step === "busy" || Boolean(blocked) || (!proposal && Boolean(refused))}
      >
        {state.step === "busy"
          ? "Working…"
          : proposal
            ? `Prepare the proposal: ${props.label}`
            : `Prepare: ${props.label}`}
      </Button>
      {state.step === "failed" ? <Notice tone="danger">{state.why}</Notice> : null}
      {state.step === "sent" ? <Notice tone="info">Sent by the wallet: {state.signature}</Notice> : null}
      {state.step === "act" ? (
        <div className="space-y-2">
          <ul className="m-0 list-disc pl-5 text-xs text-muted">
            {state.ready.lines.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
          <Notice tone={state.ready.ok ? "info" : "danger"}>
            {state.ready.ok
              ? "The program accepts it as the chain stands now."
              : `Not ready: ${state.ready.simulation.error ?? "the summary does not trust these bytes"}`}
          </Notice>
          <Button small onClick={() => sign(state.ready)} disabled={!state.ready.ok}>
            Sign and send with the wallet
          </Button>
        </div>
      ) : null}
      {state.step === "proposal" ? <ProposalView ready={state.ready} /> : null}
    </div>
  );
}

function ProposalView({ ready }: { ready: PreparedProposal }) {
  const json = JSON.stringify(ready.instruction, null, 2);
  return (
    <div className="space-y-2">
      <Notice tone={ready.simulation.ok ? "info" : "danger"}>
        {ready.simulation.ok
          ? `The program accepts it with ${ready.authority} as its signer, as the chain stands now.`
          : `The program would refuse it: ${ready.simulation.error}`}
      </Notice>
      <ul className="m-0 list-disc pl-5 text-xs text-muted">
        {ready.lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      {ready.trusted ? null : (
        <Notice tone="danger">The summary does not trust these bytes: do not propose them.</Notice>
      )}
      <p className="m-0 text-xs text-muted">
        SHA-256 of the instruction&apos;s data: <code className="break-all text-text">{ready.dataSha256}</code>, to
        compare with what Squads shows before voting.
      </p>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-dim">The instruction, for the Squads transaction builder</span>
        <CopyButton text={json} label="the instruction as JSON" />
      </div>
      <pre className="m-0 max-h-64 overflow-auto rounded-sm bg-raised p-3 text-xs">{json}</pre>
    </div>
  );
}
