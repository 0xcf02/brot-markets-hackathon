/**
 * Purpose: the Victory Screen, in the site's Dialog at its wide size (a bottom sheet on phones), as Lucas's prototype
 *          draws it (prototype-lab/victory-screen): Baked with the coin the baker won and a line in a bubble, "You
 *          called it.", what was won (net) in the campaign's currency (and in US$ for SOL, display only), the
 *          multiple; then what went in (Turbo and a voucher's part named), what came back, the pot and the result; the
 *          campaign; and the share panel.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (the Victory Screen, Brioche card #100)
 */
"use client";

import { Dialog } from "@/components/ui/dialog";
import { KindTile } from "@/components/ui/kind-tile";
import { StateChip } from "@/components/ui/state-chip";
import { asset } from "@/lib/base-path";
import { ART } from "./card-draw";
import { WIN } from "./copy";
import type { WinView } from "./present";
import { VictoryShare } from "./victory-share";

type Props = { open: boolean; onClose: () => void; view: WinView; url: string };

export function VictoryDialog({ open, onClose, view, url }: Props) {
  return (
    <Dialog open={open} title={WIN.title} badge={<StateChip state="paid" />} onClose={onClose} size="wide">
      {open ? <Body view={view} url={url} onClose={onClose} /> : null}
    </Dialog>
  );
}

function Body({ view, url, onClose }: Omit<Props, "open">) {
  return (
    <>
      <div className="vs-hero">
        <div className="vs-pet">
          <span className="vs-say">{view.line}</span>
          {/* eslint-disable-next-line @next/next/no-img-element -- the site's own picture, already sized */}
          <img src={asset(ART[view.money])} alt={WIN.artAlt(view.money)} width={240} height={240} />
        </div>
        <p className="vs-title">{WIN.called}</p>
        <p className="vs-net">{view.net}</p>
        {view.usd ? <p className="vs-usd">{view.usd}</p> : null}
        <p className="vs-mult">
          <b>{view.multiple}</b> {WIN.whatYouPutIn}
        </p>
      </div>
      <dl className="vs-facts">
        <div>
          <dt>{WIN.putIn}</dt>
          <dd>
            {view.entered} {WIN.on} <span className="vs-side">{view.sides}</span>
          </dd>
          {view.enteredTurbo ? <small>{WIN.inclTurbo(view.enteredTurbo)}</small> : null}
          {view.enteredVoucher ? <small>{WIN.inclVoucher(view.enteredVoucher)}</small> : null}
        </div>
        <div>
          <dt>{WIN.cameBack}</dt>
          <dd>{view.received}</dd>
          {view.receivedTurbo ? <small>{WIN.inclTurbo(view.receivedTurbo)}</small> : null}
        </div>
        <div>
          <dt>{WIN.pot}</dt>
          <dd>{view.pot}</dd>
          <small>{WIN.won(view.outcome, view.resolvedOn)}</small>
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
        <KindTile kind={view.kind} />
        <span>
          <b>{view.question}</b>
          <small>{WIN.campaignHint}</small>
        </span>
      </button>
      <VictoryShare view={view} url={url} />
    </>
  );
}
