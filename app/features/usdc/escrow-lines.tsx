/**
 * Purpose: a USDC payout held in the connected wallet's escrow of this campaign (Sprint 29b; V5-PROGRAM-SPEC section
 *          5.13; FD 2026-10-29): the units it holds, read from the escrow's own token account, and the release that
 *          moves them to the wallet's USDC account, signed by the recipient (`escrow_release`), through the site's A-3
 *          act (the SDK's builder, the summary of the bytes, the simulation). Nothing shows when no escrow holds units.
 * Version: 0.0.1
 * Sprint:  37b (the site in USDC, switched off)
 */
"use client";

import { useEffect, useState } from "react";
import type { Address } from "@solana/kit";

import { tx } from "@/lib/brot";
import { BUILT_FOR } from "@/lib/deploy";
import { rpc } from "@/lib/rpc";
import { ActSheet } from "@/features/act/act-sheet";
import { prepareSiteAct } from "@/features/act/site-act";
import type { PageData } from "@/features/campaign-page/load";
import { ESCROW } from "./copy-usdc";
import { usdcText } from "./money";
import { readCampaignMint, readEscrow, type HeldEscrow } from "./reads";

export function EscrowLines(a: { data: PageData; wallet: string | null; round: number; onSent: () => void }) {
  const [held, setHeld] = useState<{ mint: Address; escrow: HeldEscrow } | null>(null);
  const { address } = a.data;
  useEffect(() => {
    if (!a.wallet) return;
    const wallet = a.wallet;
    let live = true;
    (async () => {
      const mint = await readCampaignMint(rpc, address);
      const escrow = mint ? await readEscrow(rpc, address, wallet, mint) : null;
      if (live) setHeld(mint && escrow && escrow.units > 0n ? { mint, escrow } : null);
    })().catch(() => live && setHeld(null));
    return () => {
      live = false;
    };
  }, [address, a.wallet, a.round]);
  if (!held || !a.wallet) return null;
  return (
    <div className="space-y-2 border-t border-line pt-3 text-sm" data-testid="usdc-escrow">
      <b className="block text-xs text-muted">{ESCROW.title}</b>
      <p className="m-0 tabular-nums">{ESCROW.held(usdcText(held.escrow.units))}</p>
      {held.escrow.frozen ? (
        <p className="m-0 text-muted">{ESCROW.frozen}</p>
      ) : (
        <>
          <p className="m-0 text-xs text-muted">{ESCROW.how}</p>
          <ActSheet
            label={ESCROW.button}
            tone="secondary"
            onSent={a.onSent}
            prepare={(signer) =>
              prepareSiteAct({
                rpc,
                wallet: signer,
                deploySlot: BUILT_FOR,
                build: (recipient) =>
                  tx.buildEscrowRelease({ source: address as Address, recipient: recipient.address, mint: held.mint, signer: recipient }),
              })
            }
          />
        </>
      )}
    </div>
  );
}
