/**
 * Purpose: the Victory Screen, in the site's Dialog at its wide size (a bottom sheet on phones), as the founder's
 *          redesign draws it (2026-11-13, "Victory Modal"): "Paid to your wallet"; Baked beside the amount on a desktop
 *          and above it on a phone, the amount counting up, the multiple as a chip with the entry (and its US$ value
 *          for SOL, display only); one receipt for what went in, what came back and the pot, with the way back to the
 *          campaign; and the share panel. The background takes the coin's tint.
 * Version: 0.2.0 (the redesign; 0.1.0, Lucas's prototype)
 * Sprint:  outside the roadmap (the Victory Screen, Brioche card #100)
 */
"use client";

import type { CSSProperties } from "react";

import { Dialog } from "@/components/ui/dialog";
import { asset } from "@/lib/base-path";
import { ART } from "./card-draw";
import { WIN } from "./copy";
import { TILE, type WinView } from "./present";
import { useCountUp } from "./use-count-up";
import { VictoryShare } from "./victory-share";

type Props = { open: boolean; onClose: () => void; view: WinView; url: string };

export function VictoryDialog({ open, onClose, view, url }: Props) {
  const badge = (
    <span className="vs-paid">
      <i aria-hidden="true" />
      {WIN.paid}
    </span>
  );
  return (
    <Dialog open={open} title={WIN.title} badge={badge} onClose={onClose} size="wide">
      {open ? <Body view={view} url={url} onClose={onClose} /> : null}
    </Dialog>
  );
}

function Body({ view, url, onClose }: Omit<Props, "open">) {
  const amount = useCountUp(view.net);
  const tile = view.tile ?? TILE[view.kind];
  // The amount fits the column beside Baked: larger for a short amount, never past 92 px.
  const size = Math.min(92, Math.floor(376 / (Math.max(9, view.net.length) * 0.42)));
  const side = view.enteredTurbo ? WIN.turbo(view.enteredTurbo) : null;
  return (
    <div className={`vs-wrap vs-${view.money.toLowerCase()}`}>
      <div className="vs-bg" aria-hidden="true" />
      <div className="vs-hero">
        <div className="vs-pet">
          <div className="vs-glow" aria-hidden="true" />
          {/* eslint-disable-next-line @next/next/no-img-element -- the site's own picture, already sized */}
          <img src={asset(ART[view.money])} alt={WIN.artAlt(view.money)} width={260} height={260} />
          <span className="vs-say">{view.line}</span>
        </div>
        <div className="vs-lead">
          <p className="vs-title">{WIN.called}</p>
          <p className="vs-net" style={{ "--vs-net": `${size}px` } as CSSProperties}>
            {amount}
          </p>
          <div className="vs-mult">
            <b>{view.multiple}</b>
            <span>
              {WIN.yourEntry(view.entered)}
              {view.usd ? ` · ${view.usd}` : ""}
            </span>
          </div>
        </div>
      </div>
      <div className="vs-receipt">
        <dl className="vs-facts">
          <div>
            <dt>{WIN.putIn}</dt>
            <dd>{view.entered}</dd>
            <small>
              <span className="vs-side">{view.sides}</span>
              {side}
              {view.enteredVoucher ? ` · ${WIN.voucher(view.enteredVoucher)}` : ""}
            </small>
          </div>
          <div>
            <dt>{WIN.cameBack}</dt>
            <dd className="vs-back">{view.received}</dd>
            {view.receivedTurbo ? <small>{WIN.inclTurbo(view.receivedTurbo)}</small> : null}
          </div>
          <div>
            <dt>{WIN.pot}</dt>
            <dd>{view.pot}</dd>
            <small>{WIN.won(view.outcomeWord ?? view.outcome, view.resolvedShort)}</small>
          </div>
        </dl>
        <button
          type="button"
          className="vs-camp"
          onClick={() => {
            onClose();
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
        >
          <span className="vs-tile" aria-hidden="true">
            {tile.letter}
          </span>
          <span className="vs-camp-text">
            <b>{view.question}</b>
            <small>{view.tile ? WIN.potHint(tile.label) : WIN.campaignHint(tile.label)}</small>
          </span>
          <span aria-hidden="true">→</span>
        </button>
      </div>
      <VictoryShare view={view} url={url} />
    </div>
  );
}
