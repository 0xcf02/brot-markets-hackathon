/**
 * Purpose: a pot's whole life on the indexer's fake chain (Sprint 50, lane qs), shared by the pot tests: question 63's
 *          shape, three prices and "none", A with 2 SOL on answer 1 and B with 1 SOL on answer 0 and 0.5 on "none";
 *          answer 1 wins and every payment is made. `to` stops it open, resolved or closed; `house` opens it as a
 *          demonstration (the house, one operator key).
 * Version: 0.1.0
 * Sprint:  50 (lane qs)
 */
import { potCakeAddress, PotSettleMode } from "@brot/sdk/read";

import type { Rec } from "./cake-chain";
import * as P from "./pot-chain";

export const CAKE = await potCakeAddress(P.POT as never);
export const T = { A: P.BAKER_A, B: P.BAKER_B };
const rec = (i: number, time: bigint): Rec => ({ i, value: 1_000n * BigInt(i + 1), time, slot: 100n, exponent: -8 });

/** Question 63's life: A puts 2 SOL on answer 1, B 1 SOL on answer 0 and 0.5 on "none"; answer 1 wins; all is paid. */
export function life(
  to: "open" | "resolved" | "closed" = "closed",
  house = false,
  mode: PotSettleMode = PotSettleMode.Split,
) {
  const txs = [P.opening(P.askF4, CAKE, { house, operators: house ? [P.SPONSOR as never] : [] })];
  const at = (n: number, ...events: Parameters<typeof P.landed>[2]) =>
    P.landed(String.fromCharCode(98 + n), 11 + n, events, [P.POT, CAKE]);
  txs.push(at(0, P.joined(1n, T.A, 1, P.SOL)));
  txs.push(at(1, P.joined(2n, T.B, 0, P.SOL)));
  txs.push(at(2, P.joined(3n, T.A, 1, P.SOL, { index: 1 })));
  txs.push(at(3, P.joined(4n, T.B, 3, P.SOL / 2n)));
  if (to === "open") return txs;
  const opens = P.OPENS;
  txs.push(at(4, P.recorded(CAKE, 5n, 0, [rec(0, opens), rec(1, opens), rec(2, opens)])));
  txs.push(at(5, P.recorded(CAKE, 6n, 1, [rec(0, P.DEADLINE), rec(1, P.DEADLINE), rec(2, P.DEADLINE)])));
  txs.push(at(6, P.resolvedCake(CAKE, 7n, 0b10)));
  if (to === "resolved") return txs;
  txs.push(at(7, P.confirmed(8n), P.finalized(9n, mode, 0b10)));
  txs.push(at(8, P.entrySettled(10n, T.A, 1, 3_200_000_000n, 2n * P.SOL), P.entrySettled(11n, T.B, 0, 0n, P.SOL)));
  txs.push(at(9, P.entrySettled(12n, T.B, 3, 0n, P.SOL / 2n), P.feeCollected(13n, 100_000_000n)));
  txs.push(at(10, P.shareSettled(14n, 10_000_000n), P.prizeSettled(15n, 4n * P.SOL)));
  txs.push(at(11, P.closedPot(16n)));
  return txs;
}
