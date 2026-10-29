/**
 * Purpose: /sponsored (Sprint 34): the showcase of open campaigns with a sponsor's added prize, by bracket
 *          (showcase.ts), from the read API's campaign list (its v5 `sponsors`) and the config's sponsor range read
 *          through the site's RPC, every page of it up to the cap (showcase.ts), which the page names when reached.
 *          Each campaign links to its page; nothing is signed here.
 * Version: 0.1.1 (Sprint 34's review: every page, up to the cap)
 * Sprint:  34 (the site for v5)
 */
"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { configAddress, decodeGlobalConfig, fetchRaw } from "@brot/sdk/read";

import { api, type Campaign } from "@/lib/api-client";
import { rpc } from "@/lib/rpc";
import { toCard } from "@/features/campaigns/model";
import { SHOWCASE } from "./copy";
import { readOpen, showcaseOf, type Bracket, type SponsoredDto } from "./showcase";

type Row = Campaign & SponsoredDto;
type Ready = { status: "ready"; brackets: Bracket<Row>[]; now: bigint; read: number; total: number };
type State = { status: "loading" } | { status: "failed" } | Ready;

async function load(): Promise<Ready> {
  const [list, configRaw] = await Promise.all([
    readOpen((q) => api.listCampaigns(q)),
    configAddress().then((at) => fetchRaw(rpc, at)),
  ]);
  if (!configRaw) throw new Error("no config");
  const limits = decodeGlobalConfig(configRaw).limits;
  const rows = list.campaigns as Row[];
  const brackets = showcaseOf(rows, limits.sponsorMinUsd, limits.sponsorMaxUsd);
  return { status: "ready", brackets, now: BigInt(list.chainTime), read: rows.length, total: list.total };
}

export function ShowcasePage() {
  const [state, setState] = useState<State>({ status: "loading" });
  useEffect(() => {
    let live = true;
    load().then(
      (ready) => live && setState(ready),
      () => live && setState({ status: "failed" }),
    );
    return () => {
      live = false;
    };
  }, []);
  return (
    <div className="mx-auto max-w-3xl space-y-4" data-testid="showcase">
      <header className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted">{SHOWCASE.kicker}</p>
        <h1 className="font-display text-4xl font-bold">{SHOWCASE.title}</h1>
        <p className="text-sm text-dim">{SHOWCASE.lead}</p>
      </header>
      {state.status === "loading" ? <p className="text-sm text-muted">{SHOWCASE.loading}</p> : null}
      {state.status === "failed" ? <p className="text-sm text-warn">{SHOWCASE.failed}</p> : null}
      {state.status === "ready"
        ? state.brackets.map((b) => (
            <section key={b.from.toString()} className="panel space-y-2" data-bracket={b.from.toString()}>
              <h2 className="panel-head">{SHOWCASE.bracket(b.from, b.to)}</h2>
              {b.campaigns.length === 0 ? (
                <p className="m-0 text-sm text-muted">{SHOWCASE.none}</p>
              ) : (
                <ul className="m-0 list-none space-y-1 p-0 text-sm">
                  {b.campaigns.map((p) => (
                    <li key={p.campaign.address}>
                      <Link href={`/c/${p.campaign.id}`} className="underline">
                        {SHOWCASE.item(toCard(p.campaign, state.now).title, p.top, p.sponsors)}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))
        : null}
    </div>
  );
}
