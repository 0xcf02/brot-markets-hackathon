/**
 * Purpose: Sprint 50's lifecycle walk extended to Sprint 51's four formats (the brief's item 4; fix round, coordinator): from a
 *          seed, a pot of F8 (a race on prices), F9 (a slot's period), F10 (a count) or F11 (a ranking), in SOL or USDC, takes
 *          joins on random answers and by random bakers, is decided (a touch, a crossing, or the measures; a race with no touch
 *          resolves "none"), and is finished by a team confirm or by the review window's lapse alone, tallied, settled and
 *          closed with I25 after every instruction (`stepBooks`) and every unit at a named payee. `BROT_WALK_SEEDS` sets the
 *          count (12 a format and currency by default). Needs the SBF build. Filter: `bun test tests/ -t "new formats walk"`.
 * Version: 0.1.0
 * Sprint:  51 (fix round)
 */
import { describe, expect, test } from "bun:test";

import * as P from "./program";
import { joinPot } from "./questions-pot-flow";
import { ask, E8, openPot, PotFormat, potWorld, readPot, type PotAt } from "./questions-pot-kit";
import { resolvePot } from "./questions-pot-records";
import { clockAt, closeOut, openRaceOf, resolveAtClose, touch } from "./questions-new-kit";
import { crossAt, opened as openedWhen, resolved } from "./questions-when-kit";
import { rng } from "./questions-race-walk-kit";
import { expectOk, fundedWallet } from "./setup";
import type { UsdcWorld } from "./usdc-support";
import { USD, usdcBaker } from "./usdc-support";

const SEEDS = Number(process.env.BROT_WALK_SEEDS ?? 12);
type Format = "race" | "when" | "count" | "rank";
const FORMATS = (1 << 2) | (1 << PotFormat.HowMany) | (1 << PotFormat.Ranking);

async function lifecycle(format: Format, seed: number, usdc: boolean) {
  const next = rng(seed * 8 + (usdc ? 1 : 0) + ["race", "when", "count", "rank"].indexOf(format) * 2);
  const pick = (n: number) => Math.floor(next() * n);
  const unit = usdc ? 10n * USD : P.SOL;
  let w: UsdcWorld,
    at: PotAt,
    answers: number,
    join: (b: Awaited<ReturnType<typeof fundedWallet>>, a: number, n: bigint) => Promise<unknown>;
  let decide: () => Promise<void>;
  if (format === "race") {
    const r = await openRaceOf(["BTC", "SOL"], { usdc });
    ({ w, at } = r);
    answers = 3;
    join = (b, a, n) => joinPot(r.w, b, r.at, a, n, { live: r.live }).then(expectOk);
    decide = async () => {
      const i = pick(2);
      const t = r.opens + 60n * BigInt(5 + pick(100));
      if (pick(4) > 0) {
        clockAt(r.w, t + 30n);
        const feed = i === 0 ? "BTC" : "SOL";
        expectOk(await touch(r.w, r.at, i, feed, t, i === 0 ? 100_001n * E8 : 141n * E8));
      }
      expectOk(await resolveAtClose(r.w, r.at));
    };
  } else if (format === "when") {
    const o = await openedWhen({ usdc });
    ({ w, at } = o);
    answers = 4;
    join = (b, a, n) => joinPot(o.w, b, o.at, a, n).then(expectOk);
    decide = async () => {
      expectOk(await crossAt(o, o.slot + BigInt(pick(5)), o.t + BigInt(3_600 + pick(170_000))));
      await resolved(o);
    };
  } else {
    w = await potWorld({ formats: FORMATS });
    const count = format === "count";
    const a = ask(w, {
      usdc,
      format: count ? PotFormat.HowMany : PotFormat.Ranking,
      answerCount: count ? 3 : 6,
      ...(count ? { values: [1n, 2n, 0n, 0n, 0n, 0n, 0n, 0n] } : {}),
    });
    const made = await openPot(w, a, "paid");
    expectOk(made.sent);
    at = made;
    answers = count ? 3 : 6;
    const [ww, aa] = [w, at];
    join = (b, an, n) => joinPot(ww, b, aa, an, n).then(expectOk);
    decide = async () => {
      const to = [0, 1, 2].map(() => BigInt(70 + pick(60)) * E8);
      await resolvePot(ww, aa, [100n * E8, 100n * E8, 100n * E8], to);
    };
  }
  const bakers = [];
  for (let i = 0; i < 3; i++) bakers.push(await (usdc ? usdcBaker(w) : fundedWallet(w, 1_000n)));
  expect(readPot(w, at.pot).answer_count).toBe(answers);
  let ops = 0;
  for (let i = 1 + pick(5); i > 0; i--) {
    await join(bakers[pick(3)]!, pick(answers), BigInt(1 + pick(4)) * unit);
    ops++;
  }
  await decide();
  await closeOut(w, at, bakers, usdc, { lapse: pick(2) === 0 });
  return ops + 1;
}

describe("new formats walk", () => {
  for (const format of ["race", "when", "count", "rank"] as Format[]) {
    for (const usdc of [false, true]) {
      test(`${format} ${usdc ? "USDC" : "SOL"}: ${SEEDS} seeded lifecycles close to the last unit with I25 after every instruction`, async () => {
        let ops = 0;
        for (let seed = 1; seed <= SEEDS; seed++) ops += await lifecycle(format, seed, usdc);
        console.log(`new formats walk ${format} ${usdc ? "USDC" : "SOL"}: ${SEEDS} seeds, ${ops} joins and decisions`);
        expect(ops).toBeGreaterThan(SEEDS);
      }, 600_000);
    }
  }
});
