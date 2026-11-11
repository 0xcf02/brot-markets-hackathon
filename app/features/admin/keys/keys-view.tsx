/**
 * Purpose: the Keys page's body in the browser (Sprint 38): every API key with its holder, status, quota and use (the
 *          label and contact only for a record signer, as the ledger cut them), a key's acts for a signer (rotate:
 *          a new key for the same holder and quota, the old one stopped at once; revoke, optionally erasing the label
 *          and contact, which waits while the holder still has another active key, as the ledger insists: the fix
 *          round), and the form that issues a key: a label and an optional contact the team chose (a channel handle;
 *          neither may look like an email, as the ledger refuses one: a policy aid) and a daily quota. A new key is
 *          shown once, here, with the words that it will not be shown again; the ledger holds only its hash. An erase
 *          whose checkpoint failed is said as such.
 * Version: 0.2.0 (the fix round: the cluster, the erase rule, the label's email check, the checkpoint's warning)
 * Sprint:  38 (the open API with keys, built switched off)
 */
"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, TextInput } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { DataTable, EmptyRow, NUM, TD } from "../discord/table";
import { when } from "../ops/frame";
import { looksLikeEmail } from "./request-text";
import { otherActive, type KeysList } from "./schema";
import { useKeys, type KeysState } from "./use-keys";

/** The daily quota a new key is offered with [PROP]; the ledger takes 1 to 100,000. */
export const DEFAULT_QUOTA = 10_000;

function Outcome({ state }: { state: KeysState }) {
  if (state.step === "failed") return <Notice tone="danger">{state.message}</Notice>;
  if (state.step !== "done") return null;
  return (
    <Notice tone={state.warn ? "warn" : "info"}>
      {state.text}
      {state.warn ? <span className="mt-2 block">{state.warn}</span> : null}
      {state.key ? (
        <span className="mt-2 block">
          Copy the key now: it is shown once, and the ledger keeps only its hash.{" "}
          <code className="break-all text-text" data-testid="new-api-key">
            {state.key}
          </code>
        </span>
      ) : null}
    </Notice>
  );
}

export function KeysView({ list, cluster }: { list: KeysList; cluster: string }) {
  const keys = useKeys(cluster);
  const signer = list.role === "signer";
  const [erase, setErase] = useState(false);
  const busy = keys.state.step === "busy";
  return (
    <div className="space-y-5">
      <DataTable
        id="api-keys"
        title="API keys"
        hint={`use counted per UTC day; today is ${list.day}`}
        head={["Key", "Holder", "Status", "Quota a day", "Today", "7 days", "Issued", signer ? "Acts" : ""]}
        left={3}
      >
        {list.keys.length === 0 ? <EmptyRow span={8} text="No API key issued yet." /> : null}
        {list.keys.map((k) => {
          const waits = otherActive(list.keys, k);
          return (
            <tr key={k.key_id}>
              <td className={TD}>
                <code>{k.key_id}</code>
              </td>
              <td className={TD}>
                {k.erased ? <span className="text-dim">erased</span> : (k.label ?? k.holder_id)}
                {k.contact ? <div className="text-xs text-dim">{k.contact}</div> : null}
              </td>
              <td className={TD}>
                {k.status === "active" ? "active" : `revoked ${when(k.revoked_at)}`}
                {k.replaced_by ? <div className="text-xs text-dim">replaced by {k.replaced_by}</div> : null}
              </td>
              <td className={NUM}>{k.quota_daily.toLocaleString("en-US")}</td>
              <td className={NUM}>{k.used_today.toLocaleString("en-US")}</td>
              <td className={NUM}>{k.used_7_days.toLocaleString("en-US")}</td>
              <td className={TD}>
                {when(k.issued_at)}
                <div className="text-xs text-dim">by {k.issued_by}</div>
              </td>
              <td className={TD}>
                {signer && k.status === "active" ? (
                  <span className="flex gap-2">
                    <Button small variant="secondary" disabled={busy} onClick={() => keys.rotate(k.key_id)}>
                      Rotate
                    </Button>
                    <Button
                      small
                      variant="secondary"
                      disabled={busy || (erase && waits)}
                      title={erase && waits ? "The holder has another active key: revoke it first" : undefined}
                      onClick={() => keys.revoke(k.key_id, erase)}
                    >
                      Revoke
                    </Button>
                  </span>
                ) : signer && !k.erased && !waits ? (
                  <Button small variant="secondary" disabled={busy} onClick={() => keys.revoke(k.key_id, true)}>
                    Erase label
                  </Button>
                ) : signer && !k.erased ? (
                  <span className="text-xs text-dim">erase waits: the holder has an active key</span>
                ) : null}
              </td>
            </tr>
          );
        })}
      </DataTable>
      {signer ? (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={erase} onChange={(e) => setErase(e.target.checked)} />
          On revoke, also erase the holder&apos;s label and contact (only once no other key of theirs is active)
        </label>
      ) : (
        <Notice tone="info">
          Only a wallet on LEDGER_RECORD_SIGNERS sees holders and issues, rotates or revokes keys.
        </Notice>
      )}
      <Outcome state={keys.state} />
      {signer ? <IssueKey busy={busy} onIssue={keys.issue} /> : null}
    </div>
  );
}

function IssueKey({ busy, onIssue }: { busy: boolean; onIssue: ReturnType<typeof useKeys>["issue"] }) {
  const [label, setLabel] = useState("");
  const [contact, setContact] = useState("");
  const [quota, setQuota] = useState(String(DEFAULT_QUOTA));
  const n = Number(quota);
  const badQuota = !Number.isInteger(n) || n < 1 || n > 100_000;
  const [labelEmail, contactEmail] = [looksLikeEmail(label), looksLikeEmail(contact)];
  return (
    <Card as="section" aria-labelledby="issue-key" className="space-y-3 p-4">
      <h2 id="issue-key" className="panel-head">
        Issue a key{" "}
        <span className="hint">made in this browser; your team wallet signs; the ledger keeps its hash</span>
      </h2>
      <div className="grid grid-cols-1 gap-3 min-[760px]:grid-cols-3">
        <Field label="Label (who holds it)" error={labelEmail ? "An email is not kept" : undefined}>
          {({ id }) => <TextInput id={id} value={label} maxLength={64} onChange={(e) => setLabel(e.target.value)} />}
        </Field>
        <Field
          label="Contact (optional; a handle, not an email)"
          error={contactEmail ? "An email is not kept" : undefined}
        >
          {({ id }) => (
            <TextInput id={id} value={contact} maxLength={120} onChange={(e) => setContact(e.target.value)} />
          )}
        </Field>
        <Field label="Requests a UTC day" error={badQuota ? "1 to 100,000" : undefined}>
          {({ id }) => (
            <TextInput id={id} value={quota} inputMode="numeric" onChange={(e) => setQuota(e.target.value.trim())} />
          )}
        </Field>
      </div>
      <Button
        small
        disabled={busy || label.trim() === "" || badQuota || labelEmail || contactEmail}
        onClick={() =>
          onIssue({ label: label.trim(), contact: contact.trim() === "" ? null : contact.trim(), quota_daily: n })
        }
      >
        Make, sign and issue
      </Button>
    </Card>
  );
}
