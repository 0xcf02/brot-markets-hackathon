/**
 * Purpose: the re-check panel (BR-23; P1 §4.4 "Anyone can re-check. Same account, same answer"; spec 3.7): the account,
 *          its owner, the field the reader reads, the raw value and the slot it was read at, and commands that fetch the
 *          same bytes through any RPC, to copy. Once a result is recorded, the SDK's `recheck(campaign, rpcUrl)` runs on
 *          request through this site's RPC and shows the recorded value beside the one read again.
 * Version: 0.2.0 (Sprint 46's fix round: a kind 9 or 10 void's `observed` never shown as recorded, `observedShown`, and
 *          a share's values in percent; diff audit L-1, red team M1 and I6)
 * Sprint:  11 (site: campaign page and entry); 46
 */
"use client";

import { useState } from "react";
import { ChevronDown, Terminal } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { Outcome, recheck, type Recheck } from "@/lib/brot";
import { CLUSTER, RPC_URL } from "@/lib/config";
import { RECHECK } from "./copy";
import { CopyButton } from "./copy-button";
import { grouped, rawText, valueWithUnit } from "./format";
import type { PageData } from "./load";
import { READER, type Proof } from "./proof";
import { DECODE, recheckCommands } from "./recheck-commands";
import { observedShown } from "./states";

export function RecheckPanel({ data, proof }: { data: PageData; proof: Proof }) {
  const c = data.campaign;
  const commands = recheckCommands({
    kind: proof.kind,
    account: proof.account,
    campaign: data.address,
    rpcUrl: RPC_URL,
    cluster: CLUSTER,
  });
  const [tab, setTab] = useState(commands[0].label as string);
  const [result, setResult] = useState<Recheck | "running" | "failed" | null>(null);
  const resolved = c.outcome !== Outcome.Unresolved;
  const command = commands.find((x) => x.label === tab) ?? commands[0];
  const run = () => {
    setResult("running");
    recheck(data.address, RPC_URL).then(setResult, () => setResult("failed"));
  };
  const rows: [string, string][] = [
    [RECHECK.owner, `${READER[proof.kind].owner} · ${READER[proof.kind].ownerId}`],
    [RECHECK.field, READER[proof.kind].field],
    ...(proof.value !== null
      ? ([[RECHECK.value, rawText(proof.value, proof.price ? proof.price.exponent : null)]] as [string, string][])
      : []),
    [RECHECK.slot, grouped(data.chain.slot)],
    ...(proof.price
      ? ([[RECHECK.exponent, `${proof.price.exponent} · ${grouped(proof.price.conf)}`]] as [string, string][])
      : []),
  ];
  return (
    <details className="panel cp-recheck">
      <summary>
        <span className="cp-sum-title">
          <Terminal className="size-[15px]" aria-hidden="true" />
          {RECHECK.title}
        </span>
        <span className="hint">{RECHECK.hint}</span>
        <ChevronDown className="size-4" aria-hidden="true" />
      </summary>
      <dl className="m-0 mt-3 text-sm">
        <div className="border-t border-line py-2">
          <dt className="text-muted">{RECHECK.account}</dt>
          <dd className="m-0 flex flex-wrap items-center gap-2">
            <span className="break-all font-mono text-xs">{proof.account}</span>
            <CopyButton text={proof.account} label={RECHECK.account} />
          </dd>
        </div>
        {rows.map(([label, value]) => (
          <div
            key={label}
            className="grid grid-cols-[minmax(0,9.5rem)_1fr] gap-3 border-t border-line py-2 max-sm:grid-cols-1 max-sm:gap-0.5"
          >
            <dt className="text-muted">{label}</dt>
            <dd className="m-0 break-all font-mono text-xs">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-3 space-y-2">
        <Segmented
          label={RECHECK.command}
          items={commands.map((x) => ({ id: x.label, label: x.label }))}
          value={tab}
          onChange={setTab}
        />
        <pre
          tabIndex={0}
          aria-label={`${command.label} command`}
          className="m-0 overflow-x-auto whitespace-pre rounded-sm bg-bg p-3 font-mono text-[11px] leading-relaxed"
        >
          <code>{command.text}</code>
        </pre>
        <CopyButton text={command.text} label={command.label} />
        <p className="m-0 text-xs text-muted">{DECODE[proof.kind]}</p>
        <p className="m-0 text-xs text-muted">{RECHECK.anyRpc}</p>
      </div>
      {resolved ? <RecheckResult result={result} onRun={run} kind={proof.kind} outcome={c.outcome} /> : null}
    </details>
  );
}

/** A value the re-check shows: kinds 9 and 10 in their units (a share in percent), every other kind as before. */
const shownValue = (kind: Proof["kind"], value: bigint) =>
  kind === "clock" || kind === "stake-share" ? valueWithUnit(kind, value, 0) : grouped(value);

export function RecheckResult(a: {
  result: Recheck | "running" | "failed" | null;
  onRun: () => void;
  kind: Proof["kind"];
  outcome: Outcome;
}) {
  const { result, onRun } = a;
  const done = result !== null && result !== "running" && result !== "failed" ? result : null;
  // A kind 9 or 10 void's `observed` is no value the program recorded (the state card hides it too).
  const recorded = observedShown(a.kind, a.outcome === Outcome.Void ? "VOID" : "READ");
  const verdict = done
    ? done.matches === null
      ? RECHECK.cannot(done.note)
      : done.matches
        ? RECHECK.matches
        : done.consistent
          ? RECHECK.consistent
          : RECHECK.differs
    : null;
  return (
    <div className="mt-3 space-y-2 border-t border-line pt-3 text-sm">
      <Button variant="secondary" onClick={onRun} disabled={result === "running"}>
        {result === "running" ? RECHECK.running : RECHECK.run}
      </Button>
      {result === "failed" ? <p className="m-0 text-warn">{RECHECK.failed}</p> : null}
      {done ? (
        <div aria-live="polite" className="space-y-1">
          {recorded ? (
            <p className="m-0 font-mono text-xs">
              {RECHECK.recorded}: {shownValue(a.kind, done.recorded)} · {RECHECK.reread}:{" "}
              {done.reread === null ? "—" : shownValue(a.kind, done.reread)}
            </p>
          ) : null}
          <p className="m-0">{verdict}</p>
        </div>
      ) : null}
    </div>
  );
}
