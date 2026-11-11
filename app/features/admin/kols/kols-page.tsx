/**
 * Purpose: the team panel's KOLs page (/admin/kols; Sprint 33; V5-PROGRAM-SPEC 1.0.5 §5.2): the whitelist of partner
 *          KOLs the admins keep here (the ledger's team-signed log, with who added each and when), each KOL's level,
 *          credits and expiry as the chain's last `CreditsSet` left them (the indexer), its Levain goal progress and the
 *          package a reached level prepares (the ledger's statements), a form to add a KOL (a signed record, then its
 *          name by a signed request, kept outside the chained text), and one KOL's acts (kol-acts.tsx). On mainnet the
 *          credits are the multisig's only, and the page names no credits authority there. A KOL just put on the list
 *          shows when its grant opens, 10 minutes after the record (Sprint 36, lane s36f1).
 * Version: 0.1.1 (Sprint 36: the whitelist's wait; 0.1.0, Sprint 33)
 * Sprint:  33 (the team panel for v5); 36
 */
"use client";

import { useState } from "react";
import { isAddress } from "@solana/kit";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, TextInput } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { DataTable, EmptyRow, NUM, TD } from "../discord/table";
import { Short, when } from "../ops/frame";
import { ledgerNote, useLedger } from "../ops/use-ledger";
import type { KolsSlice } from "../ops/slices";
import { useConfig } from "../ops/use-config";
import { onListAt, opensAt, WAIT_WORDS } from "./grant";
import { KolActs, type KolView } from "./kol-acts";

export function KolsPage(props: KolsSlice) {
  const { read } = useConfig();
  const [open, setOpen] = useState<string | null>(null);
  const kols = props.kols;
  const credits = new Map(props.credits.map((c) => [c.creator, c]));
  const levain = props.levain;
  const progress = new Map((levain?.progress ?? []).map((p) => [p.creator, p]));
  const packages = new Map((levain?.packages ?? []).map((p) => [p.creator, p]));
  return (
    <div className="space-y-5">
      <DataTable
        id="kols"
        title="Partner KOLs"
        hint="the whitelist, credits and goals"
        head={["KOL", "Wallet", "On the list", "Credits L/B/B", "Level", "Expires", "Goal"]}
        left={3}
      >
        {kols.length === 0 ? <EmptyRow span={7} text="No KOL on the whitelist yet." /> : null}
        {kols.map((k) => {
          const c = credits.get(k.wallet);
          const p = progress.get(k.wallet);
          return (
            <tr key={k.id} className="cursor-pointer" onClick={() => setOpen(open === k.id ? null : k.id)}>
              <td className={TD}>
                {k.private?.name ?? k.id} <span className="text-xs text-dim">{k.id}</span>
              </td>
              <td className={TD}>
                <Short value={k.wallet} />
              </td>
              <td className={TD}>
                {k.removed_at !== null
                  ? `removed ${when(k.removed_at)} (${k.reason})`
                  : opensAt(k, props.now) !== null
                    ? `grant opens ${when(k.added_at)} (${WAIT_WORDS} after the record)`
                    : `since ${when(k.added_at)}`}
                <div className="text-xs text-dim">
                  by <Short value={k.removed_by ?? k.added_by} />
                </div>
              </td>
              <td className={NUM}>{c && !c.closed ? `${c.loaf} / ${c.batch} / ${c.bakery}` : "—"}</td>
              <td className={NUM}>{c && !c.closed ? c.level : "—"}</td>
              <td className={NUM}>{c && !c.closed ? when(c.expires_at) : "—"}</td>
              <td className={NUM}>
                {p
                  ? `US$${(Number(p.volume_usd_micros) / 1e6).toLocaleString("en-US")} · ${p.wallets} wallets${p.reached ? ` · level ${p.reached}` : ""}`
                  : "—"}
              </td>
            </tr>
          );
        })}
      </DataTable>
      {open !== null && read.state === "ok"
        ? (() => {
            const k = kols.find((x) => x.id === open)!;
            const pkg = packages.get(k.wallet);
            const view: KolView = {
              ...{ id: k.id, wallet: k.wallet, onList: onListAt(k, props.now), opensAt: opensAt(k, props.now) },
              suggested: pkg ? { level: pkg.level, loaf: pkg.loaf, batch: pkg.batch, bakery: pkg.bakery } : null,
            };
            return (
              <Card as="section" className="space-y-2 p-4">
                <h2 className="panel-head">{k.private?.name ?? k.id}: credits</h2>
                <KolActs kol={view} config={read.config} />
              </Card>
            );
          })()
        : null}
      {read.state === "failed" ? <Notice tone="danger">The config could not be read: {read.why}</Notice> : null}
      <AddKol />
    </div>
  );
}

function AddKol() {
  const [wallet, setWallet] = useState("");
  const [name, setName] = useState("");
  const ledger = useLedger();
  const note = ledgerNote(ledger.state);
  const bad = wallet !== "" && !isAddress(wallet);
  async function add() {
    const written = (await ledger.record("levain", "kol.add", "new", { wallet })) as { subject?: string } | null;
    if (written?.subject && name.trim() !== "")
      await ledger.request(`private/levain`, {
        purpose: "private.set",
        domain: "levain",
        subject: written.subject,
        payload: { displayName: name.trim() },
      });
  }
  return (
    <Card as="section" aria-labelledby="add-kol" className="space-y-3 p-4">
      <h2 id="add-kol" className="panel-head">
        Add a KOL <span className="hint">a record your team wallet signs</span>
      </h2>
      <div className="grid grid-cols-1 gap-3 min-[760px]:grid-cols-2">
        <Field label="Wallet" error={bad ? "Not a Solana address" : undefined}>
          {({ id }) => (
            <TextInput
              id={id}
              value={wallet}
              spellCheck={false}
              autoComplete="off"
              onChange={(e) => setWallet(e.target.value.trim())}
            />
          )}
        </Field>
        <Field label="Name (kept outside the signed record)">
          {({ id }) => <TextInput id={id} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />}
        </Field>
      </div>
      <Button small onClick={add} disabled={bad || wallet === "" || ledger.state.step === "busy"}>
        Sign and add
      </Button>
      {note ? <Notice tone={note.tone}>{note.text}</Notice> : null}
    </Card>
  );
}
