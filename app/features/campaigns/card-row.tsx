/**
 * Purpose: a campaign on one line (the approved prototype's `.card-row`), for the home page's "Closing soon" and
 *          "Answered recently": the campaign's picture, the sentence and its kind and pot, then what the box needs on
 *          the right (the YES share and the close, amber under 24 hours; or the answer and where its payout is). Since
 *          0.3.0 the picture leads the row (card-icon.tsx: the asset's or the token's, the kind tile without one), so the
 *          token's small picture after the pot (Sprint 43) is gone; the row is one link, so the mint's copy button and
 *          explorer link are on the card and the campaign page, and the title already ends with the mint's suffix.
 *          A closed campaign's row links its own opening (card-key.ts), as its card does.
 * Version: 0.3.1 (2026-11-14: a closed row links its opening; 0.3.0, the picture at the head, Ronaldo, 2026-11-13;
 *          0.2.0, Sprint 43: the token's picture; 0.1.0, the row)
 * Sprint:  10 (campaign list), in the UI overhaul; 43; outside the roadmap, 2026-11-13 and 2026-11-14
 */
import Link from "next/link";
import type { ReactNode } from "react";

import { cx } from "@/components/ui/cx";
import { cardHref } from "./card-key";
import { CardIcon } from "./card-icon";
import { kindLabel } from "./card-parts";
import type { Card } from "./model";
import { short } from "../usdc/money";

export function CardRow({ card, right, soon }: { card: Card; right: ReactNode; soon?: boolean }) {
  return (
    <Link className={cx("card-row", soon && "is-soon")} href={cardHref(card)}>
      <CardIcon card={card} />
      <span className="card-row-text">
        <b>{card.title}</b>
        <span>
          {kindLabel(card)} · {short(card.potLamports + card.prizeLamports, card.money)} pot
        </span>
      </span>
      <span className="card-row-right">{right}</span>
    </Link>
  );
}
