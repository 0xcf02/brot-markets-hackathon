/**
 * Purpose: a house demonstration is no leg of a Fornada (QUESTION-FORMATS-SPEC sections 5.3 and 6.12; Sprint 53's fix round, red team
 *          M1; [PROP]): `fornada_create` refuses a leg whose origin is House and whose kind is 9 to 19 (`FornadaLegIsDemonstration`),
 *          for the house opener and a team key, one demonstration among wallet-opened legs included, and nothing is held (`fornada_refs`
 *          stays 0, the Fornada is not created). Before it, an operator, the house opener, a team key and the admin, each refused at the
 *          join, bought a ticket over three kind 11 demonstrations. A Fornada over legs wallets opened of the same kinds is created. Needs
 *          the SBF build (the devnet one). Filter: `bun test tests/ -t "is no leg of a Fornada"`.
 * Version: 0.1.0
 * Sprint:  53 (kinds 11 to 14 and the house demonstrations)
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";

import { join, readCampaign } from "./flows";
import { gone, readFornada, tryBuy, tryCreate } from "./fornada-kit";
import * as P from "./program";
import { poolsWorld, REAL, windowDeadline, type PoolsWorld } from "./questions-pools-kit";
import { openedPool } from "./questions-pools-open";
import { expectError, expectOk, fundedWallet, now } from "./setup";

const K = P.ReaderKind;
const WEEK = 7n * P.DAY;
const WINDOW = 3n * P.DAY;

/** Three kind 11 campaigns (targets one lamport apart) opened by `path`, the house's with one operator key. */
async function legs(w: PoolsWorld, path: "house" | "paid", operators?: Address[]) {
  const out: Address[] = [];
  for (let i = 0n; i < 3n; i++) {
    const o = await openedPool(w, {
      kind: K.DammV2FeesAtLeast,
      target: REAL.dammProtocolA + 17n * P.SOL + i,
      deadlineAt: now(w.client) + WEEK,
      path,
      ...(operators ? { operators } : {}),
    });
    out.push(o.campaign);
  }
  return out;
}

describe("a house demonstration is no leg of a Fornada", () => {
  test("three house demonstrations of kind 11 are refused as legs, by the house opener and by a team key, and nothing is held", async () => {
    const w = await poolsWorld({ fornada: true });
    const op = await fundedWallet(w);
    const demos = await legs(w, "house", [op.address]);
    // The join refuses each key it names, so the Fornada must not be the door: the red team's ticket needed this create.
    for (const who of [op, w.opener, w.team, w.admin])
      expectError(await join(w, who, demos[0]!, { side: P.Side.Yes, amount: P.SOL }), "OperatorCannotJoin");
    for (const maker of [w.opener, w.team]) {
      const made = await tryCreate(w, maker, demos);
      expectError(made.sent, "FornadaLegIsDemonstration");
      expect(gone(w, made.fornada)).toBe(true);
    }
    for (const leg of demos) expect(readCampaign(w, leg).fornada_refs).toBe(0);
  });

  test("one house demonstration among two wallet-opened legs is enough to refuse the Fornada, in any position", async () => {
    const w = await poolsWorld({ fornada: true });
    const wallet = await legs(w, "paid");
    const demo = (
      await openedPool(w, {
        kind: K.DbcGraduatedWithin,
        target: WINDOW,
        deadlineAt: windowDeadline(w, WINDOW),
      })
    ).campaign;
    for (const order of [
      [demo, wallet[0]!, wallet[1]!],
      [wallet[0]!, demo, wallet[1]!],
      [wallet[0]!, wallet[1]!, demo],
    ]) {
      const made = await tryCreate(w, w.opener, order);
      expectError(made.sent, "FornadaLegIsDemonstration");
      expect(gone(w, made.fornada)).toBe(true);
    }
    for (const leg of [demo, ...wallet.slice(0, 2)]) expect(readCampaign(w, leg).fornada_refs).toBe(0);
  });

  test("three campaigns wallets opened of kind 11 are legs: the Fornada is created, holds each once, and sells a ticket", async () => {
    const w = await poolsWorld({ fornada: true });
    const wallet = await legs(w, "paid");
    const made = await tryCreate(w, w.opener, wallet);
    expectOk(made.sent);
    for (const leg of wallet) expect(readCampaign(w, leg).fornada_refs).toBe(1);
    const f = readFornada(w, made.fornada);
    const baker = await fundedWallet(w);
    const bought = await tryBuy(w, baker, made.fornada, wallet, {
      picks: [P.Side.Yes, P.Side.Yes, P.Side.Yes],
      stake: f.min_stake as bigint,
    });
    expectOk(bought.sent);
  });
});
