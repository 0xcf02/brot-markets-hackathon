/**
 * Purpose: a token as the site names it, wherever it names one (Sprint 43 §7.1, answer 5):
 *          `[icon] $TICKER · 7xKX…Dny4 [copy] [explorer]`. The mint address is the identity: a ticker and a picture are
 *          the token creator's own choice and any token can copy another's, so neither stands alone (A-11, extended);
 *          the mint is always beside them, shortened, copied whole and linked to the explorer. A reviewed name
 *          (content/account-names.json) wins over the ticker, with the picture and the mint still beside it. No ticker
 *          a screen may print (the SDK's `tickerOf`): "Token".
 * Version: 0.1.0
 * Sprint:  43 (the token beside its ticker)
 */
"use client";

import { cx } from "@/components/ui/cx";
import { AddressLinks } from "./address-links";
import { TokenIcon } from "./token-icon";
import { tokenTitle, type TokenRef } from "./token-ref";

export function TokenLabel({ token, className }: { token: TokenRef; className?: string }) {
  const title = tokenTitle(token);
  return (
    <span className={cx("token-label", className)}>
      <TokenIcon mint={token.mint} ticker={token.reviewed ?? token.ticker} />
      <b className="token-label-name">{title}</b>
      <span className="token-label-sep" aria-hidden="true">
        ·
      </span>
      <AddressLinks address={token.mint} label={`${title} mint address`} />
    </span>
  );
}
