/**
 * Purpose: a campaign on one line (the approved prototype's `.card-row`), for the home page's "Closing soon" and
 *          "Answered recently": the kind tile, the sentence and its kind and pot, then what the box needs on the right
 *          (the YES share and the close, amber under 24 hours; or the answer and where its payout is). Since Sprint 43
 *          a graduation row shows its token's picture after the pot; the row is one link, so the mint's copy button and
 *          explorer link are on the card and the campaign page, and the title already ends with the mint's suffix.
 * Version: 0.2.0 (Sprint 43: the token's picture; 0.1.0, the row)
 * Sprint:  10 (campaign list), in the UI overhaul; 43
 */
import Link from "next/link";
import type { ReactNode } from "react";

import { cx } from "@/components/ui/cx";
import { TokenIcon } from "@/features/tokens/token-icon";
import { KindTileOf, kindLabel } from "./card-parts";
import type { Card } from "./model";
import { short } from "../usdc/money";

export function CardRow({ card, right, soon }: { card: Card; right: ReactNode; soon?: boolean }) {
  return (
    <Link className={cx("card-row", soon && "is-soon")} href={`/c/${card.id}`}>
      <KindTileOf card={card} small />
      <span className="card-row-text">
        <b>{card.title}</b>
        <span>
          {kindLabel(card)} · {short(card.potLamports + card.prizeLamports, card.money)} pot
          {card.token ? (
            <>
              {" · "}
              <TokenIcon mint={card.token.mint} ticker={card.token.reviewed ?? card.token.ticker} />
            </>
          ) : null}
        </span>
      </span>
      <span className="card-row-right">{right}</span>
    </Link>
  );
}
