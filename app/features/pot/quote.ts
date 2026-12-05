/**
 * Purpose: what an amount typed in the join panel would receive if its answer won, as the pot stands (QUESTION-FORMATS-SPEC
 *          1.0.5 section 14; Sprint 50's fix round, red team H-1): the program's own snapshot and payout for THAT entry, weighed a
 *          landing margin later as the preparation signs it, never a rate per SOL and never a floor. Pure.
 * Version: 0.1.0
 * Sprint:  50 (lane qw, the fix round)
 */
import { Currency, potStandingRow, type ChainTime, type Pot } from "@brot/sdk/read";
import { CAKE_LANDING_MARGIN_SECS } from "@brot/sdk/tx";

import { POT_COPY } from "./copy";
import { moneyText } from "./model-parts";

/**
 * What `amount` entered on `answer` would receive if it won, as the pot stands, for the join panel; `null` once entries are
 * closed or for no amount. The entry is weighed a landing margin later, as the preparation signs it.
 */
export function potQuote(a: { pot: Pot; chain: ChainTime; answer: number; amount: bigint; name: string }) {
  const { pot, chain, answer, amount } = a;
  if (amount <= 0n || chain.unixTimestamp >= pot.entriesCloseAt || answer < 0 || answer >= pot.answerCount) return null;
  const weighAt = chain.unixTimestamp + CAKE_LANDING_MARGIN_SECS;
  const row = potStandingRow(pot, answer, chain.unixTimestamp, amount, weighAt);
  const usdc = pot.currency === Currency.Usdc;
  return {
    pays: row.pays,
    line: POT_COPY.quote(a.name, moneyText(amount, usdc), moneyText(row.pays, usdc), usdc),
    tip: POT_COPY.quoteTip,
  };
}
