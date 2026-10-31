/**
 * Purpose: what the connected wallet is owed in USDC on a campaign that its USDC account cannot take (Sprint 37b and its
 *          fix round): 1, a payout held for a missing USDC account [FD 2026-10-31, Ronaldo: the keeper never opens it]:
 *          the wallet opens its own USDC account (about 0.002 SOL, its own rent), and the payout follows; 2, a payout
 *          moved into the wallet's escrow (Sprint 29b), found by any mint it may be in, so it stays visible after the
 *          campaign closed: its units, and the release signed by the recipient, to its own USDC account or, when that
 *          account is frozen or no longer the wallet's, to another USDC account of its own (FD 2026-10-29). Every act
 *          goes through the site's A-3 sheet. Amounts and the frozen state carry `rr-mask` (privacy L1).
 * Version: 0.1.0 (the fix round)
 * Sprint:  37b (the site in USDC, switched off)
 */
"use client";

import { useEffect, useState } from "react";
import { isAddress, type Address } from "@solana/kit";
import { TOKEN_ACCOUNT_LEN, type TokenAccount } from "@brot/sdk/read";

import { tx } from "@/lib/brot";
import { BUILT_FOR } from "@/lib/deploy";
import { api } from "@/lib/api-client";
import { rpc } from "@/lib/rpc";
import { ActSheet } from "@/features/act/act-sheet";
import { prepareSiteAct } from "@/features/act/site-act";
import { ESCROW, OPEN_ACCOUNT } from "./copy-usdc";
import { usdcText } from "./money";
import { findEscrow, mintsOf, readUsdcAccount, type HeldEscrow } from "./reads";

type Seen = { escrow: HeldEscrow | null; mint: Address | null; account: TokenAccount | null; reserved: boolean };

/** Whether `account` can take a release: there, the wallet's own, not frozen. */
export const usable = (account: TokenAccount | null, wallet: string): boolean =>
  account !== null && account.owner === wallet && account.state === "initialized";

export function UsdcOwedLines(a: { campaign: string; wallet: string | null; owed: boolean; round: number; onSent: () => void }) {
  const [seen, setSeen] = useState<Seen | null>(null);
  const [to, setTo] = useState("");
  const { campaign, wallet } = a;
  useEffect(() => {
    if (!wallet) return;
    let live = true;
    (async () => {
      // The indexer's payouts of this campaign (lane s37a), when the read API answers: a part reserved for this
      // wallet's missing account, or moved into its escrow and in which mint. It names the campaign, never the wallet.
      const paid = await api.getCampaignPayouts(campaign, { limit: 500 }).catch(() => null);
      const mine = (paid?.items ?? []).filter((p) => p.recipient === wallet);
      const reserved = mine.some((p) => p.destination === "reserved");
      const escrow = await findEscrow(rpc, campaign, wallet, mine.flatMap((p) => (p.mint ? [p.mint as Address] : [])));
      const mint = escrow?.mint ?? (mine[0]?.mint as Address | undefined) ?? (await mintsOf(rpc, campaign))[0] ?? null;
      const account = mint ? await readUsdcAccount(rpc, wallet, mint) : null;
      if (live) setSeen({ escrow, mint, account, reserved });
    })().catch(() => live && setSeen(null));
    return () => {
      live = false;
    };
  }, [campaign, wallet, a.round]);
  if (!seen || !wallet) return null;
  const { escrow, mint, account } = seen;
  const missing = (a.owed || seen.reserved) && mint !== null && account === null && !escrow;
  if (!escrow && !missing) return null;
  const other = to.trim();
  const elsewhere = escrow && !usable(account, wallet);
  return (
    <div className="space-y-2 border-t border-line pt-3 text-sm" data-testid="usdc-owed">
      {missing && mint ? (
        <>
          <b className="block text-xs text-muted">{OPEN_ACCOUNT.title}</b>
          <p className="m-0">{OPEN_ACCOUNT.text}</p>
          <ActSheet
            label={OPEN_ACCOUNT.button}
            tone="secondary"
            onSent={a.onSent}
            prepare={(signer) =>
              prepareSiteAct({
                ...{ rpc, wallet: signer, deploySlot: BUILT_FOR, allow: "ata", rentSizes: [TOKEN_ACCOUNT_LEN] },
                build: (owner) => tx.buildOpenUsdcAccount({ owner, mint }),
              })
            }
          />
        </>
      ) : null}
      {escrow ? (
        <>
          <b className="block text-xs text-muted">{ESCROW.title}</b>
          <p className="rr-mask m-0 tabular-nums">{ESCROW.held(usdcText(escrow.units))}</p>
          {escrow.frozen ? <p className="rr-mask m-0 text-muted">{ESCROW.frozen}</p> : null}
          {!escrow.frozen && elsewhere ? (
            <label className="block text-xs">
              <span className="block text-muted">{ESCROW.other}</span>
              <input className="input w-full font-mono" value={to} onChange={(e) => setTo(e.target.value)} />
            </label>
          ) : null}
          {!escrow.frozen ? (
            <ActSheet
              label={elsewhere ? ESCROW.buttonOther : ESCROW.button}
              tone="secondary"
              onSent={a.onSent}
              disabled={elsewhere ? !isAddress(other) : false}
              prepare={(signer) =>
                prepareSiteAct({
                  rpc,
                  wallet: signer,
                  deploySlot: BUILT_FOR,
                  build: (recipient) =>
                    tx.buildEscrowRelease({
                      ...{ source: campaign as Address, recipient: recipient.address, mint: escrow.mint, signer: recipient },
                      ...(elsewhere && isAddress(other) ? { to: other as Address } : {}),
                    }),
                })
              }
            />
          ) : null}
        </>
      ) : null}
    </div>
  );
}
