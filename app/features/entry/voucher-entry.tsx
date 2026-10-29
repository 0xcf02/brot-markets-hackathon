/**
 * Purpose: "Pay with a voucher" on a campaign's page (V5-PROGRAM-SPEC 1.0.5 §5.8; Sprint 34): shown while the campaign
 *          takes entries and the connected wallet holds a voucher that fits it (voucher.ts); the baker picks the
 *          voucher and a side, may add Turbo from its own SOL, and the act sheet prepares the join (A-3) for the wallet
 *          to sign. The whole voucher becomes the entry, and the words say that its amount never comes back as SOL.
 *          The sheet starts over when the voucher, the side or Turbo changes, and the preparation reads this wallet's
 *          regular join record first (voucher.ts).
 * Version: 0.2.0 (the review round: the sheet keyed by its inputs, the regular join's record; 0.1.0, built)
 * Sprint:  34 (the site for v5)
 */
"use client";

import { useEffect, useState } from "react";
import { address } from "@solana/kit";
import { formatUtc } from "@brot/sdk/read";

import { BUILT_FOR } from "@/lib/deploy";
import { rpc } from "@/lib/rpc";
import { ActSheet } from "@/features/act/act-sheet";
import { actKey } from "@/features/act/sign-check";
import type { PageData } from "@/features/campaign-page/load";
import { listVouchersOf, type VoucherAt } from "@/features/campaign-page/v5-reads";
import { sol4 } from "./amount";
import { VOUCHER } from "./copy-voucher";
import type { EntrySide } from "./estimate";
import { layeredStore, loadPending } from "./retry-guard";
import { turboOpen } from "./turbo";
import { browserStore } from "./use-rents";
import { prepareVoucherEntry, voucherFits } from "./voucher";

export function VoucherEntry({ data, wallet, onSent }: { data: PageData; wallet: string | null; onSent: () => void }) {
  const [vouchers, setVouchers] = useState<{ wallet: string; list: VoucherAt[] } | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [side, setSide] = useState<EntrySide>("yes");
  const [turbo, setTurbo] = useState(false);
  useEffect(() => {
    if (!wallet) return;
    let live = true;
    listVouchersOf(rpc, address(wallet)).then(
      (list) => live && setVouchers({ wallet, list }),
      () => live && setVouchers(null),
    );
    return () => {
      live = false;
    };
  }, [wallet]);
  const c = data.campaign;
  const now = data.chain.unixTimestamp;
  const fit = (vouchers && vouchers.wallet === wallet ? vouchers.list : []).filter(
    (v) => wallet !== null && voucherFits(v.voucher, c, data.config, wallet, now),
  );
  if (data.view.state !== "Open" || fit.length === 0) return null;
  const chosen = fit.find((v) => v.address === picked) ?? fit[0];
  return (
    <section aria-labelledby="voucher-title" className="panel space-y-2 text-sm" data-testid="voucher-entry">
      <h2 id="voucher-title" className="panel-head">
        {VOUCHER.title}
      </h2>
      <p className="m-0 text-xs text-muted">{VOUCHER.lead}</p>
      <select
        aria-label={VOUCHER.pick}
        value={chosen.address}
        onChange={(e) => setPicked(e.target.value)}
        className="min-h-11 w-full rounded-sm border border-field-line bg-bg px-3 text-base text-text"
      >
        {fit.map((v) => (
          <option key={v.address} value={v.address}>
            {VOUCHER.option(sol4(v.voucher.lamports), formatUtc(v.voucher.expiresAt))}
          </option>
        ))}
      </select>
      <div className="flex gap-2" role="radiogroup" aria-label={VOUCHER.side}>
        {(["yes", "no"] as const).map((s) => (
          <label key={s} className="flex items-center gap-1">
            <input type="radio" checked={side === s} onChange={() => setSide(s)} />
            {s.toUpperCase()}
          </label>
        ))}
      </div>
      {turboOpen(c, data.config) ? (
        <label className="flex items-center gap-2 text-xs">
          <input type="checkbox" checked={turbo} onChange={(e) => setTurbo(e.target.checked)} />
          {VOUCHER.turbo}
        </label>
      ) : null}
      <ActSheet
        key={actKey(data.address, chosen.address, side, turbo)}
        label={VOUCHER.button(side.toUpperCase())}
        onSent={onSent}
        onMaybeSent={onSent}
        prepare={(signer) =>
          prepareVoucherEntry({
            rpc,
            wallet: signer,
            campaign: data.address,
            voucher: chosen.voucher,
            side,
            turbo: turbo && turboOpen(c, data.config),
            deploySlot: BUILT_FOR,
            pending: loadPending(layeredStore(browserStore()), data.address, signer),
          })
        }
      />
    </section>
  );
}
