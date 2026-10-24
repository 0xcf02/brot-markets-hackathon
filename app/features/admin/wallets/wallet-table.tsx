/**
 * Purpose: the platform's wallets on the Wallets tab: each role (upgrade authority, admin, pending admin, fee
 *          recipient, fee vault, team keys), its address in full (copyable, linked to the explorer) and its SOL balance,
 *          with one line on what the role can do; and the config's state above (entries running or halted).
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
"use client";

import { Card } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { formatSol } from "@/lib/brot";
import { explorerAddress } from "@/lib/config";
import { CopyButton } from "@/features/campaign-page/copy-button";
import type { Platform } from "./read";

const balance = (lamports: bigint | null) => (lamports === null ? "no account" : `${formatSol(lamports)} SOL`);

export function WalletTable({ platform }: { platform: Platform }) {
  const { config } = platform;
  return (
    <Card as="section" aria-labelledby="admin-wallets" className="min-w-0 space-y-4 p-4">
      <h2 id="admin-wallets" className="panel-head">
        Platform wallets
        <span className="hint">read from the chain now</span>
      </h2>
      {platform.entriesHalted ? (
        <Notice tone="warn">Entries and openings are paused. Payouts still run.</Notice>
      ) : (
        <p className="m-0 text-sm text-muted">
          Entries and openings are running · parameters version {config.paramsVersion} · {config.openCampaigns} open
          campaigns
        </p>
      )}
      <ul className="m-0 grid list-none gap-0 p-0">
        {platform.wallets.map((w, i) => (
          <li
            key={`${w.role}${w.address}${i}`}
            className="grid gap-1 border-t border-line py-3 min-[760px]:grid-cols-[150px_minmax(0,1fr)_auto] min-[760px]:items-center min-[760px]:gap-4"
          >
            <span className="text-sm font-semibold">{w.role}</span>
            <span className="min-w-0">
              <a
                href={explorerAddress(w.address)}
                target="_blank"
                rel="noreferrer"
                className="block truncate font-mono text-[13px] underline-offset-2 hover:underline"
              >
                {w.address}
              </a>
              <span className="block text-xs text-dim">{w.note}</span>
            </span>
            <span className="flex items-center gap-2 text-sm tabular-nums min-[760px]:justify-end">
              {balance(w.lamports)}
              <CopyButton text={w.address} label={`the ${w.role.toLowerCase()} address`} compact />
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
