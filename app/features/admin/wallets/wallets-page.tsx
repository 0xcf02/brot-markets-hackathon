/**
 * Purpose: the team panel's Wallets tab (/admin/wallets): the platform's wallets read from the chain in the browser
 *          (read.ts; public data, the site's RPC), then "Prepare a change" for the multisig (proposal-panel.tsx).
 *          Reads once on open and on "Refresh"; a failed read says so and offers to try again.
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
"use client";

import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { Skeleton } from "@/components/ui/skeleton";
import { CLUSTER } from "@/lib/config";
import { rpc } from "@/lib/rpc";
import { ProposalPanel } from "./proposal-panel";
import { readPlatform, type Platform } from "./read";
import { WalletTable } from "./wallet-table";

export function WalletsPage() {
  const [platform, setPlatform] = useState<Platform | "reading" | { failed: string }>("reading");
  // Each "Refresh" bumps the round; the effect reads for it and drops an answer that arrives after the next one.
  const [round, setRound] = useState(0);
  useEffect(() => {
    let live = true;
    readPlatform(rpc).then(
      (read) => live && setPlatform(read),
      (error: unknown) =>
        live && setPlatform({ failed: error instanceof Error ? error.message : "The cluster did not answer" }),
    );
    return () => {
      live = false;
    };
  }, [round]);
  const read = () => (setPlatform("reading"), setRound((n) => n + 1));
  return (
    <div className="space-y-5" data-testid="admin-wallets-page">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="m-0 font-display text-4xl font-bold">Wallets</h1>
          <p className="m-0 text-sm text-muted">
            The keys and vaults of the program on {CLUSTER}, as the chain holds them.
          </p>
        </div>
        <Button variant="secondary" small onClick={read} disabled={platform === "reading"}>
          <RefreshCw className="size-3.5" aria-hidden="true" />
          Refresh
        </Button>
      </header>
      {platform === "reading" ? (
        <Skeleton className="h-72 w-full" />
      ) : "failed" in platform ? (
        <Notice tone="danger">The wallets could not be read: {platform.failed}</Notice>
      ) : (
        <>
          <WalletTable platform={platform} />
          <ProposalPanel config={platform.config} />
        </>
      )}
    </div>
  );
}
