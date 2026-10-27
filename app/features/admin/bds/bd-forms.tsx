/**
 * Purpose: the BDs page's writes (Sprint 33; V5-PROGRAM-SPEC 1.0.5 §9.4), each a record the signed-in team wallet signs
 *          and the ledger keeps with its signer and time: registering a BD (its payout wallet, which the BD sends and an
 *          admin enters, Ronaldo 2026-10-25; its referrer), then its name, contact and contract reference by a signed
 *          request, kept outside the chained text; and for one BD: a new payout wallet (validated as an address, not the
 *          current one, not one of its linked creators: the ledger checks the rest), a link to a creator's wallet, an
 *          unlink, and the end of its contract. A BD's own wallet can never sign a record that names it (the ledger).
 * Version: 0.1.0
 * Sprint:  33 (the team panel for v5)
 */
"use client";

import { useState } from "react";
import { isAddress } from "@solana/kit";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Select, TextInput } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { ledgerNote, useLedger } from "../ops/use-ledger";

const Address = ({ label, value, set }: { label: string; value: string; set: (v: string) => void }) => (
  <Field label={label} error={value !== "" && !isAddress(value) ? "Not a Solana address" : undefined}>
    {({ id }) => (
      <TextInput
        id={id}
        value={value}
        spellCheck={false}
        autoComplete="off"
        onChange={(e) => set(e.target.value.trim())}
      />
    )}
  </Field>
);
const ok = (a: string) => a !== "" && isAddress(a);

export function RegisterBd({ bdIds }: { bdIds: readonly string[] }) {
  const [wallet, setWallet] = useState("");
  const [referrer, setReferrer] = useState("");
  const [name, setName] = useState("");
  const [contact, setContact] = useState("");
  const [contract, setContract] = useState("");
  const ledger = useLedger();
  const note = ledgerNote(ledger.state);
  async function register() {
    const body = { payout_wallet: wallet, referred_by: referrer === "" ? null : referrer };
    const written = (await ledger.record("bd", "bd.register", "new", body)) as { subject?: string } | null;
    if (!written?.subject || name.trim() === "") return;
    const payload = {
      displayName: name.trim(),
      ...(contact ? { contact } : {}),
      ...(contract ? { contractRef: contract } : {}),
    };
    await ledger.request("private/bd", { purpose: "private.set", domain: "bd", subject: written.subject, payload });
  }
  return (
    <Card as="section" aria-labelledby="bd-register" className="space-y-3 p-4">
      <h2 id="bd-register" className="panel-head">
        Register a BD <span className="hint">the payout wallet the BD sent you</span>
      </h2>
      <div className="grid grid-cols-1 gap-3 min-[760px]:grid-cols-2">
        <Address label="Payout wallet" value={wallet} set={setWallet} />
        <Field label="Referred by">
          {({ id }) => (
            <Select id={id} value={referrer} onChange={(e) => setReferrer(e.target.value)}>
              <option value="">No referrer</option>
              {bdIds.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {[
          ["Name (outside the signed record)", name, setName, 80],
          ["Contact", contact, setContact, 200],
          ["Contract reference", contract, setContract, 64],
        ].map(([label, value, set, max]) => (
          <Field key={label as string} label={label as string}>
            {({ id }) => (
              <TextInput
                id={id}
                value={value as string}
                maxLength={max as number}
                onChange={(e) => (set as (v: string) => void)(e.target.value)}
              />
            )}
          </Field>
        ))}
      </div>
      <Button small onClick={register} disabled={!ok(wallet) || ledger.state.step === "busy"}>
        Sign and register
      </Button>
      {note ? <Notice tone={note.tone}>{note.text}</Notice> : null}
    </Card>
  );
}

export function BdActs(props: { id: string; current: string | null; liveCreators: readonly string[] }) {
  const [wallet, setWallet] = useState("");
  const [creator, setCreator] = useState("");
  const ledger = useLedger();
  const note = ledgerNote(ledger.state);
  const walletRefused =
    wallet === props.current
      ? "That is already the BD's payout wallet"
      : props.liveCreators.includes(wallet)
        ? "A BD's wallet cannot be one of its linked creators"
        : null;
  const busy = ledger.state.step === "busy";
  return (
    <div className="space-y-3 border-t border-line pt-3">
      <div className="grid grid-cols-1 gap-3 min-[760px]:grid-cols-2">
        <div className="space-y-2">
          <Address label="New payout wallet (sent by the BD)" value={wallet} set={setWallet} />
          {walletRefused ? <Notice tone="warn">{walletRefused}</Notice> : null}
          <Button
            small
            disabled={!ok(wallet) || walletRefused !== null || busy}
            onClick={() => ledger.record("bd", "bd.wallet", props.id, { payout_wallet: wallet })}
          >
            Sign the wallet change
          </Button>
        </div>
        <div className="space-y-2">
          <Address label="Creator wallet" value={creator} set={setCreator} />
          <div className="flex flex-wrap gap-2">
            <Button
              small
              disabled={!ok(creator) || busy}
              onClick={() => ledger.record("bd", "bd.link", props.id, { creator })}
            >
              Sign the link
            </Button>
            <Button
              small
              variant="secondary"
              disabled={!props.liveCreators.includes(creator) || busy}
              onClick={() => ledger.record("bd", "bd.unlink", props.id, { creator, reason: "request" })}
            >
              Sign the unlink
            </Button>
          </div>
        </div>
      </div>
      <Button
        small
        variant="secondary"
        disabled={busy}
        onClick={() => ledger.record("bd", "bd.end", props.id, { reason: "contract" })}
      >
        Sign the end of {props.id}&apos;s contract
      </Button>
      {note ? <Notice tone={note.tone}>{note.text}</Notice> : null}
    </div>
  );
}
