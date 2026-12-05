/**
 * Purpose: house demonstrations of kind 19 (QUESTION-FORMATS-SPEC 1.0.3 section 7.9, Q-14): a Cake created with two
 *          operator keys, opened by the house, refuses on each of the four join paths (`user_join_campaign`,
 *          `user_join_with_voucher`, `seeder_join_campaign`, `sponsor_join_campaign`) its operators, the house opener,
 *          a team key and the admin (`OperatorCannotJoin`); any other wallet joins, and a campaign that is no
 *          demonstration refuses none of them. Needs the SBF build (the devnet one). Filter:
 *          `bun test tests/ -t "kind 19 house demonstration"`.
 * Version: 0.1.0
 * Sprint:  47 (the Cake and kind 19)
 */
import { describe, expect, test } from "bun:test";
import type { Address, KeyPairSigner } from "@solana/kit";

import { join } from "./flows";
import { version } from "./p1-support";
import * as P from "./program";
import { openCake } from "./questions-cake-flow";
import { cakeWorld, Format, onGrid, Source, type CakeAsk } from "./questions-cake-kit";
import { sealedEntry } from "./sealed-support";
import { expectError, expectOk, fundedWallet, now, type Sent } from "./setup";
import type { UsdcWorld } from "./usdc-support";
import { load, seed, spend } from "./vouchers";

const ask = (deadlineAt: bigint, operators?: Address[]): CakeAsk => ({
  format: Format.Duel,
  subjects: [
    { source: Source.PythPrice, group: 0, feed: "SOL" },
    { source: Source.PythPrice, group: 1, feed: "ETH" },
  ],
  deadlineAt: onGrid(deadlineAt),
  operators,
});

/** Each of the four joins by `who` on `campaign`: the user join, a voucher's, a seeder's, a sealed one. */
async function fourJoins(w: UsdcWorld, who: KeyPairSigner, campaign: Address): Promise<Sent[]> {
  const sent: Sent[] = [];
  sent.push(await join(w, who, campaign, { side: P.Side.Yes, amount: P.SOL }));
  expectOk(await load(w, w.voucherAuthority, who.address, P.SOL));
  sent.push(await spend(w, who, campaign));
  sent.push(await seed(w, who, campaign, 10n, { expectedParamsVersion: await version(w) }));
  sent.push(await sealedEntry(w, who, campaign, { side: P.Side.No, entryUsd: 10n }));
  return sent;
}

describe("kind 19 house demonstration", () => {
  test("its operators, the house opener, a team key and the admin cannot join it, on any of the four paths", async () => {
    const w = await cakeWorld();
    const [op1, op2] = [await fundedWallet(w), await fundedWallet(w)];
    const o = await openCake(w, ask(now(w.client) + 7n * P.DAY, [op1.address, op2.address]), "house");
    expectOk(o.sent);
    for (const who of [op1, op2, w.opener, w.team, w.admin]) {
      for (const sent of await fourJoins(w, who, o.campaign)) expectError(sent, "OperatorCannotJoin");
    }
    const anyone = await fundedWallet(w);
    expectOk(await join(w, anyone, o.campaign, { side: P.Side.No, amount: P.SOL }));
  });

  test("a demonstration's operator joins a house campaign that is no demonstration: no path refuses it as one", async () => {
    const w = await cakeWorld();
    const op = await fundedWallet(w);
    const demo = await openCake(w, ask(now(w.client) + 7n * P.DAY, [op.address, op.address]), "house");
    expectOk(demo.sent);
    const plain = await openCake(w, ask(now(w.client) + 8n * P.DAY), "house");
    expectOk(plain.sent);
    const sent = await fourJoins(w, op, plain.campaign);
    // Each path's own rules still apply (the sealed entry's switch, a seeder's window); none refuses an operator.
    expectOk(sent[0]!);
    expectOk(sent[1]!);
    expect(sent.map((s) => (s.ok ? null : s.code)).filter((code) => code === 6332)).toEqual([]);
  });
});
