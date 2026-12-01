/**
 * Purpose: section 13's budget of `cake_record` with TEN counter subjects against its line of 150,000 CU (QUESTION-FORMATS-SPEC
 *          1.0.6; Sprint 54, "not built, not measured" until the Cake read a counter): a kind 19 duel of five DAMM v2 pools against five
 *          more, its Cake created in a transaction of its own (ten pools do not fit one transaction with the opening, spec 8.2) and the
 *          campaign attached in the same slot, then the measures recorded together. Also printed: `cake_create` and `cake_resolve` of
 *          the same Cake. The least and the greatest of `RUNS` runs (a bump try costs 1,500 CU, so one run is noise). Needs the SBF build.
 *          Filter: `bun test tests/ -t "ten counters"`.
 * Version: 0.1.0
 * Sprint:  54 (the Cake's subjects on sources 6 and 8)
 */
import { describe, expect, test } from "bun:test";

import { newId } from "./flows";
import * as P from "./program";
import { cakeRecordIx, cakeResolveIx, later, openCake } from "./questions-cake-flow";
import { cakeCreateIx, Format, onGrid, Source, type CakeAsk } from "./questions-cake-kit";
import { addresses, counterWorld, setDamm, WSOL } from "./questions-counters-kit";
import { expectOk, now, send } from "./setup";

const RUNS = 24;
const LINE = 150_000;

/** The world with ten pools counting 1,000 each, the Cake created alone and the campaign attached after it. */
async function tenCounters() {
  const w = await counterWorld();
  const pools = await addresses(10);
  for (const pool of pools) setDamm(w, pool, { lpA: 1_000n });
  const ask: CakeAsk = {
    format: Format.Duel,
    subjects: pools.map((pool, i) => ({ source: Source.DammV2Fees, field: 0, group: i < 5 ? 0 : 1, pool })),
    deadlineAt: onGrid(now(w.client) + 7n * 86_400n),
    mint: WSOL,
  };
  const id = newId();
  const campaign = await P.campaignPda(id);
  const created = await send(w, [await cakeCreateIx(w.opener, campaign, ask)]);
  expectOk(created);
  const o = await openCake(w, ask, "house", { create: false, id });
  expectOk(o.sent);
  later(w, ask.deadlineAt + 10n - now(w.client));
  pools.forEach((pool, i) => setDamm(w, pool, { lpA: 1_000n + BigInt(i) * 7n }));
  return { w, pools, o, create: Number(created.computeUnits) };
}

describe("ten counters", () => {
  test(`cake_record of ten counter subjects: the least and the greatest of ${RUNS} runs, against ${LINE} CU`, async () => {
    const records: number[] = [];
    const resolves: number[] = [];
    const creates: number[] = [];
    for (let i = 0; i < RUNS; i++) {
      const { w, pools, o, create } = await tenCounters();
      creates.push(create);
      const record = await send(w, [cakeRecordIx(o.cake, o.campaign, 1, 0b11_1111_1111, pools)]);
      expectOk(record);
      records.push(Number(record.computeUnits));
      const resolved = await send(w, [cakeResolveIx(o.cake, o.campaign)]);
      expectOk(resolved);
      resolves.push(Number(resolved.computeUnits));
    }
    const show = (name: string, v: number[]) => `${name}: least ${Math.min(...v)}, greatest ${Math.max(...v)} of ${v.length}`;
    console.log(`${show("cake_record, ten counters", records)}; line ${LINE}`);
    console.log(show("cake_create, ten counters", creates));
    console.log(show("cake_resolve, ten counters", resolves));
    expect(Math.max(...records) <= LINE).toBe(true);
  }, 600_000);
});
