/**
 * Purpose: a pool-average campaign's window on its page (Sprint 43 section 6), inside the proof: Brot's copy of the
 *          pool's record (`PoolWindow`, read through the site's RPC, again whenever the page reloads), the 11 parts of
 *          the window with each one's average per token, the quiet ones that void the campaign, and the median so far,
 *          provisional until all 11 are copied. The keeper copies the window as the pool's record turns; anyone may.
 * Version: 0.1.0
 * Sprint:  43 (the pool-price kind's site)
 */
"use client";

import { useEffect, useState } from "react";
import { decodePoolWindow, fetchRaw, poolWindowAddress, windowStateOf, type WindowState } from "@brot/sdk/read";

import { cx } from "@/components/ui/cx";
import { rpc } from "@/lib/rpc";
import { WINDOW } from "./copy-pool-window";
import { utc, valueText } from "./format";
import type { PageData } from "./load";
import { windowView } from "./pool-window-view";

/** Brot's copy of the window, `null` until it exists (the first copy is made when entries close). */
function usePoolWindow(campaign: string, chainNow: bigint): WindowState | null {
  const [state, setState] = useState<WindowState | null>(null);
  useEffect(() => {
    let live = true;
    poolWindowAddress(campaign as Parameters<typeof poolWindowAddress>[0])
      .then((at) => fetchRaw(rpc, at))
      .then((raw) => live && setState(raw ? windowStateOf(decodePoolWindow(raw)) : null))
      .catch(() => undefined); // the panel keeps what it showed; the page's next read asks again
    return () => {
      live = false;
    };
  }, [campaign, chainNow]);
  return state;
}

export function PoolWindowPanel({ data }: { data: PageData }) {
  const c = data.campaign;
  const state = usePoolWindow(data.address, data.chain.unixTimestamp);
  const view = windowView(c, state, data.chain.unixTimestamp);
  if (!view) return null;
  const price = (v: bigint) => valueText("average", v, c.priceExponent, data.poolAsset ?? null);
  return (
    <div className="mt-3 space-y-2" data-testid="pool-window">
      <h3 className="m-0 text-sm font-semibold">{WINDOW.title}</h3>
      <p className="m-0 text-xs text-muted">
        {view.phase === "before" ? WINDOW.before(utc(c.entriesCloseAt)) : WINDOW.copied(view.copied)}
      </p>
      <ol className="m-0 grid list-none grid-cols-1 gap-1 p-0 text-xs sm:grid-cols-2">
        {view.cells.map((cell, k) => (
          <li
            key={k}
            data-status={cell.status}
            className={cx("flex justify-between gap-2 rounded-sm bg-raised px-2 py-1", cell.status === "quiet" && "text-error")}
          >
            <span>{WINDOW.part(k + 1, utc(cell.from))}</span>
            <b className="tabular-nums">
              {cell.status === "quiet" ? WINDOW.quiet : cell.average === null ? "—" : price(cell.average)}
            </b>
          </li>
        ))}
      </ol>
      {view.median !== null ? (
        <p className="m-0 text-sm">
          {view.final ? WINDOW.median : WINDOW.medianSoFar} <b className="tabular-nums">{price(view.median)}</b>
        </p>
      ) : null}
      {view.voids ? <p className="m-0 text-xs text-error">{WINDOW.voids}</p> : null}
    </div>
  );
}
