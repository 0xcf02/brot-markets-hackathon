/**
 * Purpose: section 13's budgets for Sprint 51's formats, each the least of `BROT_CU_RUNS` runs (24 by default; a bump search
 *          costs CU, so one run differs from the next, except the ten-subject opening and resolution, whose curves and operator are
 *          fixed addresses (Sprint 52, L3), so their figures are the same in every run), never extrapolated: the ten-subject `pot_open` (F10 on ten house curves)
 *          in SOL and in USDC against 220k CU and 1,232 bytes, `cake_resolve` over ten subjects against 120k CU, and `pot_join` on a
 *          race with one sponsored price read per price subject against today's join + 15% (section 13 names no extra for
 *          the reads: the figures say what they cost). Needs the SBF build. Filter: `bun test tests/ -t "new budgets"`;
 *          `BROT_PRINT_SIZES=1` prints the figures the session log carries.
 * Version: 0.1.0
 * Sprint:  51 (a race, when, how many and a ranking)
 */
import { describe, expect, test } from "bun:test";
import { createKeyPairSignerFromPrivateKeyBytes } from "@solana/kit";

import * as P from "./program";
import { cakeRecordIx, cakeResolveIx } from "./questions-cake-flow";
import { type Feed, installLive, openRaceOf } from "./questions-new-kit";
import { todaysJoin } from "./questions-pot-cu";
import { potJoinIx } from "./questions-pot-flow";
import { addressBytes, ask, openPot, PotFormat, potOpenIx, potWorld, readPot, ZERO } from "./questions-pot-kit";
import { setFixture } from "./readers";
import { expectOk, fundedWallet, send, setTime } from "./setup";
import { LIMIT, size } from "./tx-size-kit";
import { USD, usdcBaker } from "./usdc-support";

const RUNS = Number(process.env.BROT_CU_RUNS ?? 24);
const print = process.env.BROT_PRINT_SIZES === "1";
/** The fixed-address worlds give the same figure each time: two runs show it. */
const FIXED_RUNS = 2;
const least = (values: number[]) => Math.min(...values);
/** A fixed address from a fixed seed: the ten curves and the operator never change, so the question's key, the pot, the Cake and the vault do not either, and the opening's bump searches (1,500 CU a try) are the same in every run (Sprint 52, the delta red team's L3). */
const fixed = async (n: number) => (await createKeyPairSignerFromPrivateKeyBytes(new Uint8Array(32).fill(n))).address;
const FORMATS = (1 << 2) | (1 << PotFormat.Race) | (1 << PotFormat.HowMany);

/** F10 on ten house curves, `n` count ranges, in SOL or USDC. */
async function tenCurves(usdc: boolean) {
  const w = await potWorld({ formats: FORMATS });
  const list = await Promise.all(Array.from({ length: 10 }, (_, i) => fixed(i + 1)));
  list.sort((a, b) => Buffer.compare(addressBytes(a), addressBytes(b)));
  for (const c of list) setFixture(w.client, "dbc-pool-stage0", { at: c });
  const operator = await fixed(100);
  const a = ask(w, {
    curves: list,
    usdc,
    operators: [operator, ZERO],
    format: PotFormat.HowMany,
    answerCount: 4,
    values: [1n, 4n, 8n],
  });
  return { w, a, list };
}

describe("new budgets", () => {
  for (const usdc of [false, true]) {
    test(`pot_open on ten subjects, house, ${usdc ? "USDC" : "SOL"}: under 220,000 CU and 1,232 bytes`, async () => {
      const cu: number[] = [];
      let bytes = 0;
      for (let i = 0; i < FIXED_RUNS; i++) {
        const { w, a, list } = await tenCurves(usdc);
        const ix = await potOpenIx(w, a, "house", { extra: list });
        bytes = await size([ix], w.opener);
        const sent = await send(w, [ix]);
        if (!sent.ok) throw new Error(sent.error);
        cu.push(Number(sent.computeUnits));
      }
      if (print) console.log(`${least(cu)} CU, ${bytes} bytes  pot_open ten curves house ${usdc ? "USDC" : "SOL"}`);
      expect(least(cu)).toBeLessThanOrEqual(220_000);
      expect(bytes).toBeLessThanOrEqual(LIMIT);
    });
  }

  test("cake_resolve over ten subjects: under 120,000 CU", async () => {
    const cu: number[] = [];
    for (let i = 0; i < FIXED_RUNS; i++) {
      const { w, a, list } = await tenCurves(false);
      const at = await openPot(w, a, "house", { extra: list });
      expectOk(at.sent);
      for (const c of list)
        setFixture(w.client, "dbc-pool-stage0", {
          at: c,
          mutate: (_: Uint8Array, v: DataView) => {
            v.setUint8(308, 1);
            v.setBigUint64(344, (readPot(w, at.pot).opens_at as bigint) + 600n, true);
          },
        });
      setTime(w.client, (readPot(w, at.pot).opens_at as bigint) + 700n);
      expectOk(await send(w, [cakeRecordIx(at.cake, at.pot, 2, 0b11_1111_1111, list)]));
      const sent = await send(w, [cakeResolveIx(at.cake, at.pot)]);
      if (!sent.ok) throw new Error(sent.error);
      cu.push(Number(sent.computeUnits));
    }
    if (print) console.log(`${least(cu)} CU  cake_resolve ten curves`);
    expect(least(cu)).toBeLessThanOrEqual(120_000);
  });

  // [ORCH under delegation 2026-11-26] The race join's line is today's join + 15% plus 1,000 CU a price subject (section 13 says "one read
  // per price subject" and names no figure): 15,659 CU at two subjects in SOL, 17,659 at four. The sponsored account of each feed comes from a
  // constant table (`feeds/sponsored.rs`), not a bump search; the shapes are two, three and four subjects and the worst four feeds by tries.
  const SHAPES: [string, Feed[]][] = [
    ["two subjects", ["BTC", "SOL"]],
    ["three subjects", ["BTC", "SOL", "ETH"]],
    ["four subjects", ["WBTC", "BTC", "SOL", "ETH"]],
    ["the four feeds with the most tries (USDT, BTC, SOL, ETH)", ["USDT", "BTC", "SOL", "ETH"]],
  ];
  for (const usdc of [false, true]) {
    for (const [label, feeds] of SHAPES) {
      test(`pot_join on a race of ${label}, ${usdc ? "USDC" : "SOL"}: at most today's join + 15% + 1,000 CU a subject`, async () => {
        const today = await todaysJoin();
        const first: number[] = [];
        const later: number[] = [];
        for (let i = 0; i < RUNS; i++) {
          const { w, at, live } = await openRaceOf(feeds, { usdc });
          expectOk(at.sent);
          await installLive(w, feeds);
          const baker = usdc ? await usdcBaker(w) : await fundedWallet(w, 1_000n);
          const stake = usdc ? 10n * USD : P.SOL;
          const one = await send(w, [await potJoinIx(w, baker, at, 1, stake, { live })]);
          const two = await send(w, [await potJoinIx(w, baker, at, 1, stake, { live })]);
          if (!one.ok || !two.ok)
            throw new Error(`a race join was refused: ${one.ok ? "" : one.error} ${two.ok ? "" : two.error}`);
          first.push(Number(one.computeUnits));
          later.push(Number(two.computeUnits));
        }
        const line = Math.ceil((usdc ? today.usdc : today.sol) * 1.15) + 1_000 * feeds.length;
        if (print)
          console.log(
            `${least(first)} / ${least(later)} CU  pot_join race ${label} ${usdc ? "USDC" : "SOL"}, today's ${usdc ? today.usdc : today.sol}, line ${line}`,
          );
        expect(least(first)).toBeLessThanOrEqual(line);
        expect(least(later)).toBeLessThanOrEqual(line);
      }, 300_000);
    }
  }
});
