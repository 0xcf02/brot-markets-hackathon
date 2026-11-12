/**
 * Purpose: a price or pool-average campaign's ladder on its page, while entries are open (catalogue V2 and P5): the
 *          other campaigns that ask the same question at another target (same kind, account and deadline, from the
 *          read API's list, each titled as the list titles it), and the rungs one click from the creation box: two
 *          further targets on this side and the other way (rungs.ts). Each rung is its own campaign, paid as any other.
 * Version: 0.1.0
 * Sprint:  catalogue V2 and P5
 */
"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { bytesToHex, Direction, ReaderKind } from "@brot/sdk/read";

import { poolUnitOfAsset } from "@/features/campaigns/pool-unit";
import { useNamedCards } from "@/features/campaigns/curve-names";
import { toCard, type Card } from "@/features/campaigns/model";
import { loadAll } from "@/features/campaigns/use-campaigns";
import type { PageData } from "@/features/campaign-page/load";
import type { Proof } from "@/features/campaign-page/proof";
import { LADDER } from "./copy";
import { rungsOf, siblingsOf } from "./rungs";

const NO_CARDS: Card[] = [];

/** The list's cards, read once for this page; none when the read fails (the rungs still show). */
function useListCards(): Card[] {
  const [cards, setCards] = useState<Card[]>(NO_CARDS);
  useEffect(() => {
    let live = true;
    loadAll().then(
      ({ campaigns, chainTime }) => live && setCards(campaigns.map((c) => toCard(c, chainTime))),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, []);
  return useNamedCards(cards);
}

export function LadderPanel({ data, proof }: { data: PageData; proof: Proof }) {
  const c = data.campaign;
  const kind = c.kind === ReaderKind.PriceTouch ? "price" : c.kind === ReaderKind.PoolPriceAverage ? "average" : null;
  const cards = useListCards();
  if (kind === null || data.view.state !== "Open") return null;
  const self = { kind: ReaderKind[c.kind], metricAccount: c.metricAccount, deadlineAt: c.deadlineAt, address: data.address };
  const siblings = siblingsOf(cards, self);
  const rungs = rungsOf({
    kind,
    above: c.direction === Direction.Above,
    target: c.target,
    exponent: proof.price?.exponent ?? c.priceExponent,
    subject: kind === "price" ? bytesToHex(c.feedId) : c.metricAccount,
    now: kind === "price" ? proof.value : null,
    deadlineAt: c.deadlineAt,
    unit: kind === "average" ? poolUnitOfAsset(c.priceExponent, data.poolAsset ?? null) : null,
  });
  return (
    <section aria-labelledby="ladder-title" className="panel space-y-2 p-4" data-testid="ladder">
      <h2 id="ladder-title" className="m-0 text-sm font-semibold">
        {LADDER.title}
      </h2>
      <p className="m-0 text-xs text-muted">{siblings.length > 0 ? LADDER.siblings : LADDER.none}</p>
      {siblings.length > 0 ? (
        <ul className="m-0 list-none space-y-1 p-0 text-sm">
          {siblings.map((s) => (
            <li key={s.address}>
              <Link href={`/c/${s.id}`} className="underline">
                {s.title}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      {rungs.length > 0 ? (
        <>
          <p className="m-0 text-xs text-muted">{LADDER.open}</p>
          <ul className="m-0 list-none space-y-1 p-0 text-sm">
            {rungs.map((r) => (
              <li key={r.href}>
                <Link href={r.href} className="underline" data-rung={r.kind}>
                  {r.kind === "further" ? LADDER.further(r.above, r.text) : LADDER.otherWay(r.above, r.text)}
                </Link>
              </li>
            ))}
          </ul>
          <p className="m-0 text-xs text-muted">{LADDER.note}</p>
        </>
      ) : null}
    </section>
  );
}
