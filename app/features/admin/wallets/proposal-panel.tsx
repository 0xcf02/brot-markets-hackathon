/**
 * Purpose: "Prepare a change" on the Wallets tab: pick a change to the platform's wallets, type its address(es), and
 *          get the instruction the multisig will vote on, simulated against the chain now (proposal.ts): who must
 *          sign it, whether the program would accept it, and the instruction as JSON to copy into the multisig's
 *          transaction builder. A plain notice says that this page never signs or sends.
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
"use client";

import { useState } from "react";
import { CircleCheck, CircleX } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Select, TextInput } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { shortAddress, type GlobalConfig } from "@/lib/brot";
import { rpc } from "@/lib/rpc";
import { CopyButton } from "@/features/campaign-page/copy-button";
import { authorityOf, CHANGES, parseInput, prepareChange, type ChangeKind, type Prepared } from "./proposal";

type State =
  { step: "idle" } | { step: "preparing" } | { step: "ready"; prepared: Prepared } | { step: "failed"; why: string };

export function ProposalPanel({ config }: { config: GlobalConfig }) {
  const [kind, setKind] = useState<ChangeKind>("setFeeRecipient");
  const [raw, setRaw] = useState("");
  const [state, setState] = useState<State>({ step: "idle" });
  const change = CHANGES[kind];
  const authority = authorityOf(kind, config);
  const parsed = parseInput(kind, raw);
  const refused = "refused" in parsed && raw.trim() !== "" ? parsed.refused : undefined;

  async function prepare() {
    if ("refused" in parsed || !authority) return;
    setState({ step: "preparing" });
    try {
      setState({ step: "ready", prepared: await prepareChange(rpc, kind, parsed, authority) });
    } catch (error) {
      setState({ step: "failed", why: error instanceof Error ? error.message : "The cluster did not answer" });
    }
  }

  const json = state.step === "ready" ? JSON.stringify(state.prepared.instruction, null, 2) : "";
  return (
    <Card as="section" aria-labelledby="admin-change" className="min-w-0 space-y-4 p-4">
      <h2 id="admin-change" className="panel-head">
        Prepare a change
        <span className="hint">for the multisig</span>
      </h2>
      <Notice tone="info">
        This page builds and simulates the instruction only. It never signs or sends: the change happens when its
        authority signs it, which will be the 2-of-3 multisig once Sprint 16 sets it up.
      </Notice>
      <div className="grid grid-cols-1 gap-3 min-[760px]:grid-cols-2">
        <Field label="Change">
          {({ id }) => (
            <Select
              id={id}
              value={kind}
              onChange={(e) => (setKind(e.target.value as ChangeKind), setState({ step: "idle" }))}
            >
              {(Object.keys(CHANGES) as ChangeKind[]).map((k) => (
                <option key={k} value={k}>
                  {CHANGES[k].label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {change.input ? (
          <Field
            label={change.input === "address" ? "Address" : "Team keys, separated by commas"}
            help={change.input === "addresses" ? "The whole new list: it replaces the current one." : undefined}
            error={refused}
          >
            {({ id, describedBy }) => (
              <TextInput
                id={id}
                aria-describedby={describedBy}
                aria-invalid={refused ? true : undefined}
                value={raw}
                spellCheck={false}
                autoComplete="off"
                onChange={(e) => (setRaw(e.target.value), setState({ step: "idle" }))}
              />
            )}
          </Field>
        ) : null}
      </div>
      <p className="m-0 text-sm text-muted">
        Signed by the {change.by}:{" "}
        {authority ? <code className="text-text">{shortAddress(authority)}</code> : "no team key is set"}
      </p>
      <Button onClick={prepare} disabled={!authority || "refused" in parsed || state.step === "preparing"}>
        {state.step === "preparing" ? "Simulating…" : "Prepare and simulate"}
      </Button>
      <div aria-live="polite" className="space-y-3">
        {state.step === "failed" ? <Notice tone="danger">{state.why}</Notice> : null}
        {state.step === "ready" ? (
          <>
            <Notice
              tone={state.prepared.simulation.ok ? "info" : "danger"}
              icon={state.prepared.simulation.ok ? <CircleCheck /> : <CircleX />}
            >
              {state.prepared.simulation.ok
                ? "The program accepts this change as the chain stands now."
                : `The program would refuse it: ${state.prepared.simulation.error}`}
            </Notice>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-dim">{"The instruction, for the multisig's transaction builder"}</span>
              <CopyButton text={json} label="the instruction as JSON" />
            </div>
            <pre className="m-0 max-h-80 overflow-auto rounded-sm bg-raised p-3 text-xs">{json}</pre>
          </>
        ) : null}
      </div>
    </Card>
  );
}
