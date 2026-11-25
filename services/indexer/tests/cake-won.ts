/**
 * Purpose: the kind 19 lifecycle the list tests share (Sprint 49, lane qs; moved from cake-list-names.test.ts): an
 *          opening won by B1 (YES 2 SOL against B2's NO 1 SOL), settled, closed and its Cake released, and another
 *          kind's opening entered by B1 and closed.
 * Version: 0.1.0
 * Sprint:  49 (lane qs)
 */
import { SettleMode, type RpcTransaction } from "@brot/sdk/read";

import { C, C0, CAKE } from "./cake-born";
import * as K from "./cake-chain";
import { ADDR, closed, finalized, opened, resolved, SOL, txOf } from "./fake-chain";
import * as V from "./fake-chain-v5";

export const [B1, B2] = [ADDR(8), ADDR(9)];

/** A kind 19 opening (`first`, the transaction that opens it) won by B1, settled, closed and its Cake released. */
export const won = (first: RpcTransaction) => [
  first,
  txOf("b", 11, [V.join(C, 1n, B1, 0, 2n * SOL, [2n * SOL, 0n]), V.join(C, 2n, B2, 1, SOL, [2n * SOL, SOL])]),
  K.txWith("c", 12, [K.cakeResolved(CAKE, C, 1n, 1), K.resolvedCake(C, 3n, 1)], [CAKE, C]),
  txOf("e", 13, [finalized(C, 4n, SettleMode.Split)]),
  txOf("d", 14, [V.entrySettled(C, 5n, B1, 29n * (SOL / 10n), SettleMode.Split)]),
  txOf("f", 15, [closed(C, 6n)]),
  K.txWith("g", 16, [K.cakeReleased(CAKE)], [CAKE]),
];

/** Another kind's opening, entered by B1 and closed. */
export const OTHER = [
  txOf("h", 20, [opened(C0), V.join(C0, 1n, B1, 0, SOL, [SOL, 0n])]),
  txOf("i", 21, [resolved(C0, 2n, 1), finalized(C0, 3n, SettleMode.Refund), closed(C0, 4n)]),
];
