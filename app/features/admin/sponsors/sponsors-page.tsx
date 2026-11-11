/**
 * Purpose: the team panel's sponsors page (/admin/sponsors; Sprint 33; V5-PROGRAM-SPEC 1.0.5 §5.5, §9.1, §9.4): the
 *          sponsor registry from the ledger's team-signed log (each sponsor's name and logo, kept outside the chained
 *          text, its wallets and the BD who brought it, each version with who entered it and when), the prizes added
 *          and settled (the indexer: the pot part, Brot's part, and what a settlement returned of each), and the
 *          writes: registering a sponsor or replacing its wallets and BD (a record the team wallet signs), and its name
 *          and logo (a signed request). The sponsor's BD earns only on a Brot part Brot keeps (§9.4, the ledger).
 *          Since 2026-11-11 each prize's amounts in its campaign's currency (a USDC prize in USDC).
 * Version: 0.1.1 (the currency; 0.1.0, Sprint 33)
 * Sprint:  33 (the team panel for v5); USDC on devnet
 */
"use client";

import { useState } from "react";
import { isAddress } from "@solana/kit";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Select, TextInput } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { DataTable, EmptyRow, NUM, TD } from "../discord/table";
import { usdcText } from "@/features/usdc/money";
import { Short, sol, when } from "../ops/frame";
import type { SponsorsSlice } from "../ops/slices";
import { ledgerNote, useLedger } from "../ops/use-ledger";

/** An amount in its campaign's currency (2026-11-11): a USDC prize's units as USDC, never as SOL. */
const amountIn = (value: string | bigint, currency: string | undefined) =>
  currency === "Usdc"
    ? `${usdcText(BigInt(value))} USDC`
    : currency === undefined || currency === "Sol"
      ? sol(value)
      : `${value} (currency unknown)`;

export function SponsorsPage(props: SponsorsSlice) {
  const { sponsors, prizes, bdIds: bds } = props;
  return (
    <div className="space-y-5">
      <DataTable
        id="sponsor-registry"
        title="The sponsor registry"
        hint="signed records"
        head={["Sponsor", "Logo", "Wallets", "BD", "Entered"]}
        left={4}
      >
        {sponsors.length === 0 ? <EmptyRow span={5} text="No sponsor registered yet." /> : null}
        {sponsors.map((s) => {
          const v = s.versions.at(-1)!;
          return (
            <tr key={s.id}>
              <td className={TD}>
                {s.private?.name ?? s.id} <span className="text-xs text-dim">{s.id}</span>
              </td>
              <td className={TD}>{s.private?.logo ? <code className="text-xs">{s.private.logo}</code> : "—"}</td>
              <td className={TD}>
                {v.wallets.map((w) => (
                  <div key={w}>
                    <Short value={w} />
                  </div>
                ))}
              </td>
              <td className={TD}>{v.bd ?? "—"}</td>
              <td className={NUM}>
                {when(v.from)}
                <div className="text-xs text-dim">
                  by <Short value={v.signer} />
                </div>
              </td>
            </tr>
          );
        })}
      </DataTable>
      <DataTable
        id="sponsor-prizes"
        title="Prizes added and settled"
        hint="the chain, as the indexer read it"
        head={["Campaign", "Sponsor", "Paid", "Pot part", "Brot's part", "Returned", "State"]}
        left={2}
      >
        {prizes.length === 0 ? <EmptyRow span={7} text="No prize added yet." /> : null}
        {prizes.map((p) => (
          <tr key={`${p.campaign}${p.opening}${p.sponsor}`}>
            <td className={TD}>
              <Short value={p.campaign} />
            </td>
            <td className={TD}>
              <Short value={p.sponsor} /> {p.is_creator ? <span className="text-xs text-dim">creator</span> : null}
            </td>
            <td className={NUM}>{amountIn(p.paid, p.currency)}</td>
            <td className={NUM}>{amountIn(p.prize_lamports, p.currency)}</td>
            <td className={NUM}>{amountIn(p.brot_lamports, p.currency)}</td>
            <td className={NUM}>{amountIn(BigInt(p.prize_returned) + BigInt(p.brot_returned), p.currency)}</td>
            <td className={NUM}>{p.settled ? (p.brot_returned !== "0" ? "returned" : "settled") : "open"}</td>
          </tr>
        ))}
      </DataTable>
      <SponsorForm ids={sponsors.map((s) => s.id)} bds={bds} />
    </div>
  );
}

function SponsorForm({ ids, bds }: { ids: readonly string[]; bds: readonly string[] }) {
  const [subject, setSubject] = useState("new");
  const [wallets, setWallets] = useState("");
  const [bd, setBd] = useState("");
  const [name, setName] = useState("");
  const [logo, setLogo] = useState("");
  const ledger = useLedger();
  const note = ledgerNote(ledger.state);
  const list = wallets.split(/[\s,]+/).filter(Boolean);
  const bad = list.find((w) => !isAddress(w));
  const refused = bad ? `Not a Solana address: ${bad.slice(0, 12)}…` : list.length > 5 ? "At most five wallets" : null;
  const logoBad = logo !== "" && !/^https:\/\/\S+$/.test(logo) ? "An https:// address" : undefined;
  async function save() {
    const kind = subject === "new" ? "sponsor.register" : "sponsor.update";
    const written = (await ledger.record("sponsors", kind, subject, { wallets: list, bd: bd === "" ? null : bd })) as {
      subject?: string;
    } | null;
    if (!written?.subject || name.trim() === "") return;
    const payload = { displayName: name.trim(), ...(logo ? { logoRef: logo } : {}) };
    await ledger.request("private/sponsors", {
      purpose: "private.set",
      domain: "sponsors",
      subject: written.subject,
      payload,
    });
  }
  return (
    <Card as="section" aria-labelledby="sponsor-form" className="space-y-3 p-4">
      <h2 id="sponsor-form" className="panel-head">
        Register or update a sponsor <span className="hint">a record your team wallet signs</span>
      </h2>
      <div className="grid grid-cols-1 gap-3 min-[760px]:grid-cols-2">
        <Field label="Sponsor">
          {({ id }) => (
            <Select id={id} value={subject} onChange={(e) => setSubject(e.target.value)}>
              <option value="new">A new sponsor</option>
              {ids.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Brought by">
          {({ id }) => (
            <Select id={id} value={bd} onChange={(e) => setBd(e.target.value)}>
              <option value="">No BD</option>
              {bds.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Wallets it adds prizes from (one to five)" error={refused ?? undefined}>
          {({ id }) => (
            <TextInput id={id} value={wallets} spellCheck={false} onChange={(e) => setWallets(e.target.value)} />
          )}
        </Field>
        <Field label="Name (outside the signed record)">
          {({ id }) => <TextInput id={id} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />}
        </Field>
        <Field label="Logo (https://)" error={logoBad}>
          {({ id }) => (
            <TextInput id={id} value={logo} maxLength={300} onChange={(e) => setLogo(e.target.value.trim())} />
          )}
        </Field>
      </div>
      <Button
        small
        onClick={save}
        disabled={list.length === 0 || refused !== null || Boolean(logoBad) || ledger.state.step === "busy"}
      >
        Sign and save
      </Button>
      {note ? <Notice tone={note.tone}>{note.text}</Notice> : null}
    </Card>
  );
}
