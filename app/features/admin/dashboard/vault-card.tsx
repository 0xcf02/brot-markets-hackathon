/**
 * Purpose: the dashboard's fee vault card (the founders' reference, 2026-10-19: "Treasury vault"): the program's fee
 *          vault address, derived from its seed (no RPC), with a link to the explorer of the site's cluster and a word
 *          on what lands there; the keys and the balances are on the Wallets tab, which reads the chain.
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
import Link from "next/link";

import { Card } from "@/components/ui/card";
import { feeVaultAddress } from "@/lib/brot";
import { CLUSTER, explorerAddress } from "@/lib/config";

export async function VaultCard() {
  const vault = await feeVaultAddress();
  return (
    <Card as="section" aria-labelledby="admin-vault" className="space-y-2 p-4" data-testid="admin-vault">
      <h2 id="admin-vault" className="m-0 text-[15px] font-semibold">
        Fee vault · Solana {CLUSTER}
      </h2>
      <code className="block text-sm break-all text-text">{vault}</code>
      <a
        href={explorerAddress(vault)}
        target="_blank"
        rel="noreferrer"
        className="inline-block text-sm text-accent-soft underline-offset-2 hover:underline"
      >
        View on the explorer ↗
      </a>
      <p className="m-0 text-xs text-dim">
        Where Brot&apos;s fees land, until a sweep sends them to the fee recipient. Every key and balance is on{" "}
        <Link href="/admin/wallets" className="text-muted underline underline-offset-2">
          Wallets
        </Link>
        .
      </p>
    </Card>
  );
}
