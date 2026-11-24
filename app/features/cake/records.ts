/**
 * Purpose: the words of a Cake's records panel (./cake-records.tsx), pure so a test reads them (Sprint 47's fix round,
 *          item 9): a subject's name from its route key, a record's value in its unit or why there is none ("not
 *          recorded" once the route is complete, "not indexed yet" before), and the headline: "Final: <name>." only
 *          once the campaign's own result is final, the Cake's answer before that, a void in its words.
 * Version: 0.1.0
 * Sprint:  47 (lane qw, the fix round)
 */
import { bytesToHex, feedLabel, feedSymbol, formatScaled, formatSol, hexToBytes, VoidReason } from "@brot/sdk/read";
import type { CakeRoute } from "@brot/sdk/schemas";

import { voidReasonOf } from "@/features/campaign-page/copy-clock-stake";
import { CAKE_COPY } from "./copy";
import type { CakeRouteView } from "./route";

/** A subject's name from its route key: a feed's ticker, or an address shortened. */
export const nameOf = (key: string): string => {
  if (!/^[0-9a-f]{64}$/.test(key)) return `${key.slice(0, 4)}…${key.slice(-4)}`;
  const symbol = feedSymbol(bytesToHex(hexToBytes(key)));
  return symbol ? feedLabel(symbol) : `${key.slice(0, 8)}…`;
};

const valueOf = (source: string, value: string, exponent: number) => {
  const v = BigInt(value);
  if (source === "StakePoolYield") return `${formatScaled(v, -12)} SOL per token`;
  if (source === "StakePoolSize") return `${formatSol(v)} SOL`;
  return formatScaled(v, exponent);
};

type Rec = CakeRoute["subjects"][number]["baseline"];
/** A record the route does not hold: "not recorded" once the route is complete, else "not indexed yet" (item 9). */
export const recordText = (source: string, r: Rec, incomplete: boolean) =>
  r === null
    ? incomplete
      ? CAKE_COPY.records.notIndexed
      : CAKE_COPY.records.none
    : `${valueOf(source, r.value, r.exponent)}${r.stale ? ` ${CAKE_COPY.records.late}` : ""}${r.exponent_changed ? ` ${CAKE_COPY.records.scale}` : ""}`;

/**
 * The panel's first line: "Final: <name>." only once the campaign's own result is final (paid), never in review or
 * contested, where the Cake's answer is shown as the Cake's (item 9); a void's reason in its words, never its name.
 */
export function recordsHeadline(view: CakeRouteView, names: { yes: string; no: string }, final: boolean): string {
  if (view.outcome.kind === "pending") return CAKE_COPY.records.pending;
  if (view.outcome.kind === "voided") {
    const reason = VoidReason[view.outcome.reason as keyof typeof VoidReason];
    return CAKE_COPY.records.voided((reason === undefined ? null : voidReasonOf("cake", reason)) ?? "");
  }
  const won = view.outcome.winners.map((i) => (i === 0 ? names.yes : i === 1 ? names.no : `answer ${i + 1}`));
  return final ? CAKE_COPY.records.final(won.join(" and ")) : CAKE_COPY.answered(won.join(" and "));
}
