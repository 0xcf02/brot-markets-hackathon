/**
 * Purpose: "My campaigns" for a connected wallet that never opened one: the invitation. One promise in the title (1% of
 *          the entries), one action ("Open a campaign", to the creation box) with the fee page beside it, what opening
 *          costs right now at Pyth's price (the home page's own quote), the three steps from opening to the 1%, an
 *          example computed with the program's rounding and called an example, and what to know before opening:
 *          when the 1% pays back the opening, when there is none, and what bakers are told. When the wallet's
 *          history was read only in part, a closed campaign may be further back, so "Read older transactions" stays.
 * Version: 0.1.0
 * Sprint:  the creator's page (after Sprint 19's creation box)
 */
"use client";

import Link from "next/link";
import { Info, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { exactSol } from "@/features/campaign-page/copy-states";
import { openingLine } from "@/features/home/home-lead";
import { useOpeningNow } from "@/features/home/use-opening-now";
import { MC } from "./copy";
import { EXAMPLE_ENTRIES, ONE_PERCENT_BPS, shareOf } from "./model";

export type Older = { read: number; reading: boolean; onRead: () => void };

export function CreatorEmpty({ older }: { older: Older | null }) {
  const cost = openingLine(useOpeningNow());
  const example = MC.empty.example(exactSol(EXAMPLE_ENTRIES), exactSol(shareOf(EXAMPLE_ENTRIES, ONE_PERCENT_BPS)));
  return (
    <div className="pg" data-testid="creator-empty">
      <section
        className="panel pg-connect"
        aria-labelledby="mc-invite"
        data-perch="mc-invite"
        data-perch-x="0.9"
        data-perch-pose="point"
        data-perch-say={MC.empty.say}
      >
        <div className="stack">
          <h2 id="mc-invite">{MC.empty.title}</h2>
          <p className="muted m-0">{MC.empty.text}</p>
          <div className="cluster">
            <Link className="cta" href="/abrir">
              <span>
                <Plus className="size-4" aria-hidden="true" />
                {MC.open}
              </span>
            </Link>
            <Link className="btn quiet" href="/fees">
              {MC.howPaid}
            </Link>
          </div>
          <p className="m-0 text-xs text-muted">{cost}</p>
        </div>
      </section>

      <section className="pg-sec" aria-labelledby="mc-steps">
        <h2 id="mc-steps" className="t-section">
          {MC.empty.stepsTitle}
        </h2>
        <ol className="pg-path">
          {MC.empty.steps.map(([title, text], i) => (
            <li key={title}>
              <span className="pg-path-n num" aria-hidden="true">
                {String(i + 1).padStart(2, "0")}
              </span>
              <div>
                <b>{title}</b>
                <p>{text}</p>
              </div>
            </li>
          ))}
        </ol>
        <p className="pg-note">{example}</p>
      </section>

      <section className="panel stack stack-s" aria-labelledby="mc-fine">
        <h2 id="mc-fine" className="panel-head m-0">
          <Info className="size-4 text-accent-soft" aria-hidden="true" />
          {MC.empty.fineTitle}
        </h2>
        <ul className="pg-list">
          {MC.empty.fine.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </section>

      {older ? (
        <div className="flex flex-wrap items-center gap-3 text-xs text-muted">
          <span>{MC.empty.olderNote(older.read)}</span>
          <Button variant="secondary" small disabled={older.reading} onClick={older.onRead}>
            {older.reading ? MC.empty.readingOlder : MC.empty.older}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
