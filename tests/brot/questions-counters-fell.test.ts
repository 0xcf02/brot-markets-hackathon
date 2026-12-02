/**
 * Purpose: a kind 19 duel on fee counters voids when a counter fell, as a pot does (QUESTION-FORMATS-SPEC 1.0.6 section 3.2: "a
 *          field that can fall is a balance and is refused"; Sprint 54's fix round, the red team's H1), through the binary in
 *          LiteSVM: the red team's four rows (both fell; the second fell by one; the first fell by one; a reset that "grows
 *          less") and a basket whose members net to a rise, each a void `UnreadableAccount` that returns every entry to the
 *          unit, and the same duel on counters that grew, which still pays the winning side. Everything comes back: every entry,
 *          and a SEALED entry's fee too, which D54-13 [FD 2026-12-02] makes a house failure's on a house Cake (the lamports are
 *          in `questions-counters-fell-fee.test.ts`). Needs the SBF build. Filter: `bun test tests/ -t "a counter that fell"`.
 * Version: 0.1.2 (the train's fix round: sealed fees come back, D54-13; 0.1.1 had said "every entry back")
 * Sprint:  54 (the fix round)
 */
import { describe, expect, test } from "bun:test";

import { buildResolveCampaign } from "@brot/sdk/tx";

import { readCampaign } from "./flows";
import * as P from "./program";
import { cakeRecordIx, cakeResolveIx, later, openCake } from "./questions-cake-flow";
import { CakeState, Format, onGrid, Source, type CakeAsk } from "./questions-cake-kit";
import { readCake } from "./questions-cake-read";
import { bake } from "./questions-clock-settle";
import { addresses, counterWorld, OPERATORS, setDamm, WSOL } from "./questions-counters-kit";
import { settleHouse } from "./questions-pools-settle";
import { expectOk, now, send } from "./setup";

const WEEK = 7n * 86_400n;
const FELL = P.VoidReason.UnreadableAccount;

/** Two DAMM v2 pools counting their SOL side at 1,000 and 2,000, opened by the house, one baker a side; then the record at `to`. */
async function played(to: [bigint, bigint], orderDesc = 0) {
  const w = await counterWorld();
  const [a, b] = await addresses(2);
  setDamm(w, a!, { lpA: 1_000n });
  setDamm(w, b!, { lpA: 2_000n });
  const ask: CakeAsk = {
    format: Format.Duel,
    subjects: [
      { source: Source.DammV2Fees, field: 0, group: 0, pool: a },
      { source: Source.DammV2Fees, field: 0, group: 1, pool: b },
    ],
    deadlineAt: onGrid(now(w.client) + WEEK),
    mint: WSOL,
    operators: OPERATORS,
    orderDesc,
  };
  const o = await openCake(w, ask, "house");
  expectOk(o.sent);
  const baked = await bake(w, o.campaign, false);
  later(w, ask.deadlineAt + 10n - now(w.client));
  setDamm(w, a!, { lpA: to[0] });
  setDamm(w, b!, { lpA: to[1] });
  expectOk(await send(w, [cakeRecordIx(o.cake, o.campaign, 1, 0b11, [a!, b!])]));
  expectOk(await send(w, [cakeResolveIx(o.cake, o.campaign)]));
  return { w, o, ...baked };
}

/** The Cake and the campaign void with `FELL`, and the settlement gives every baker back what it paid in. */
async function voidsEveryEntryBack(r: Awaited<ReturnType<typeof played>>) {
  const cake = readCake(r.w, r.o.cake);
  expect([cake.state, cake.void_reason]).toEqual([CakeState.Void, FELL]);
  expectOk(await send(r.w, [buildResolveCampaign({ campaign: r.o.campaign, metricAccount: r.o.cake })]));
  const c = readCampaign(r.w, r.o.campaign);
  expect([c.outcome, c.void_reason]).toEqual([P.Outcome.Void, FELL]);
  const settled = await settleHouse(r.w as never, r.o.campaign, r.bakers);
  expect(settled.paid).toEqual(r.spent);
}

describe("kind 19 on a counter that fell (the red team's H1)", () => {
  const rows: [string, [bigint, bigint], number][] = [
    ["both fell, A by 1 and B by 1,000", [999n, 1_000n], 0],
    ["A held, B fell by 1: no pool earned a thing", [1_000n, 1_999n], 0],
    ["A fell by 1, B held", [999n, 2_000n], 0],
    ["A reset to zero and B grew by 5, the lower growth wins", [0n, 2_005n], 1],
  ];
  for (const [name, to, orderDesc] of rows) {
    test(`a counter that fell voids the duel and returns every entry: ${name}`, async () => {
      await voidsEveryEntryBack(await played(to, orderDesc));
    });
  }

  test("a basket nets nothing silently: +500 and -600 in one group against a still pool voids, though the sum is -100", async () => {
    const w = await counterWorld();
    const [p, q, r] = await addresses(3);
    setDamm(w, p!, { lpA: 100n });
    setDamm(w, q!, { lpA: 700n });
    setDamm(w, r!, { lpA: 50n });
    const ask: CakeAsk = {
      format: Format.Duel,
      subjects: [
        { source: Source.DammV2Fees, field: 0, group: 0, pool: p },
        { source: Source.DammV2Fees, field: 0, group: 0, pool: q },
        { source: Source.DammV2Fees, field: 0, group: 1, pool: r },
      ],
      deadlineAt: onGrid(now(w.client) + WEEK),
      mint: WSOL,
      operators: OPERATORS,
      orderDesc: 1,
    };
    const o = await openCake(w, ask, "house");
    expectOk(o.sent);
    const baked = await bake(w, o.campaign, false);
    later(w, ask.deadlineAt + 10n - now(w.client));
    setDamm(w, p!, { lpA: 600n });
    setDamm(w, q!, { lpA: 100n });
    expectOk(await send(w, [cakeRecordIx(o.cake, o.campaign, 1, 0b111, [p!, q!, r!])]));
    expectOk(await send(w, [cakeResolveIx(o.cake, o.campaign)]));
    await voidsEveryEntryBack({ w, o, ...baked });
  });

  test("a counter that stood still or grew still decides: A grew 500 against 100, YES is paid", async () => {
    const r = await played([1_500n, 2_100n]);
    const cake = readCake(r.w, r.o.cake);
    expect([cake.state, cake.winners]).toEqual([CakeState.Resolved, 1]);
    expectOk(await send(r.w, [buildResolveCampaign({ campaign: r.o.campaign, metricAccount: r.o.cake })]));
    expect(readCampaign(r.w, r.o.campaign).outcome).toBe(P.Outcome.Yes);
  });
});
