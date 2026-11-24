/**
 * Purpose: the split and the pot (P1 §3.1–3.2; spec 3.5): each side's chance (its share of the entries; none for an
 *          empty pot, L-05) and its total in SOL, the bar, the prize that belongs to no side, the whole pot, the number
 *          of entries, and the note an empty or one-sided pot needs. The wallet's own entry moved to payout-panel.tsx
 *          (Sprint 12).
 *          Since Sprint 34 the added prizes' pot parts count in the pot, said apart.
 * Version: 0.3.2 (2026-11-10: the added prizes in the bar, with their swatch; 0.3.1, Sprint 37b: in the campaign's
 *          currency; 0.3.0, Sprint 34: the added prizes)
 * Sprint:  11 (site: campaign page and entry); 12; 34
 */
import { Vault } from "lucide-react";

import { SplitBar } from "@/components/ui/split-bar";
import { useSideName } from "@/features/cake/answer-names";
import { figure, moneyOf } from "@/features/usdc/money";
import { chance } from "@/features/entry/estimate";
import { POT } from "./copy";
import { SPONSOR } from "./copy-v5";
import type { PageData } from "./load";

export function PotPanel({ data }: { data: PageData }) {
  const c = data.campaign;
  const sideName = useSideName();
  const money = moneyOf(c.currency);
  const sol4 = (v: bigint) => figure(v, money);
  const odds = chance(c.poolYes, c.poolNo);
  // Sprint 34: the added prizes' pot parts are in the pot too (R in a split), apart from the opening's prize.
  const pot = c.poolYes + c.poolNo + c.prizeLamports + c.sponsorPrizeLamports;
  const open = data.view.state === "Open";
  const note = !open
    ? null
    : c.poolYes + c.poolNo === 0n
      ? POT.empty
      : c.poolYes === 0n || c.poolNo === 0n
        ? POT.oneSided(sideName(c.poolYes > 0n ? "yes" : "no"), sideName(c.poolYes > 0n ? "no" : "yes"))
        : null;
  const side = (name: "yes" | "no", lamports: bigint) => (
    <div key={name} className={name === "yes" ? "cp-side-yes" : "cp-side-no"}>
      <small>{sideName(name)}</small>
      <strong className="num">{odds ? `${odds[name]}%` : "–"}</strong>
      <span>{POT.onSide(sol4(lamports), sideName(name), money)}</span>
    </div>
  );
  return (
    <section aria-labelledby="pot-title" className="panel">
      <h2 id="pot-title" className="panel-head">
        <Vault className="size-[15px]" aria-hidden="true" />
        {POT.title}
        <span className="hint">{POT.bakers(c.entriesOpen)}</span>
      </h2>
      {odds ? (
        <div className="cp-chance">{[side("yes", c.poolYes), side("no", c.poolNo)]}</div>
      ) : (
        <p className="cp-nochance">{POT.noEntries}</p>
      )}
      <SplitBar
        yes={Number(c.poolYes)}
        no={Number(c.poolNo)}
        prize={Number(c.prizeLamports)}
        sponsor={Number(c.sponsorPrizeLamports)}
        names={{ yes: sideName("yes"), no: sideName("no") }}
      />
      <p className="cp-prize">
        {c.prizeLamports > 0n ? <span className="cp-swatch" aria-hidden="true" /> : null}
        {c.prizeLamports > 0n
          ? POT.prize(sol4(c.prizeLamports), money)
          : c.creditUsed
            ? SPONSOR.creditNoPrize
            : POT.noPrize}
      </p>
      {c.sponsorPrizeLamports > 0n ? (
        <p className="cp-prize">
          <span className="cp-swatch-sponsor" aria-hidden="true" />
          {SPONSOR.added(sol4(c.sponsorPrizeLamports), money)}
        </p>
      ) : null}
      <p className="cp-total">
        <span>{POT.pot}</span>
        <b className="num">
          {sol4(pot)} {money}
        </b>
      </p>
      {note ? <p className="cp-pot-note">{note}</p> : null}
    </section>
  );
}
