/**
 * Purpose: kind 6, the IslandDAO check-in mirror, retired (QUESTION-FORMATS-SPEC 1.0.2 section 7.10; P-1b and ESP
 *          [FD 2026-11-17]): its reader and opening path are gone, so the program refuses it at opening
 *          (`ReaderKindNotOpen`) on the real devnet record, switched off as by default and with its bit on in
 *          `kinds_enabled` and `house_kinds` alike; its number still decodes in the test kit's enum.
 * Version: 0.1.0 (Sprint 44: the kind retired; 0.0.1, 2026-11-06, the kind's own cycle)
 * Sprint:  the IslandDAO check-in mirror (2026-11-06); 44. Needs the SBF build.
 */
import { describe, expect, test } from "bun:test";

import { DEFAULT_LIMITS, DEFAULT_SWITCHES } from "./config-defaults";
import { newId } from "./flows";
import * as I from "./instructions";
import * as I25 from "./instructions-25";
import { openingWorld, otherKind, type OpeningWorld } from "./opening";
import * as P from "./program";
import { setFixture } from "./readers";
import { expectError, expectOk, now, send } from "./setup";

const KIND = P.ReaderKind.CheckinMirror;
const BIT = 1 << KIND;

/** A house opening of kind 6 on the captured record, a week out. */
async function houseOpen(w: OpeningWorld) {
  const deadlineAt = now(w.client) + 7n * P.DAY;
  const args = { id: newId(), feedId: new Uint8Array(32), deadlineAt, maxLamports: 0n, ...otherKind(KIND, 55n) };
  const record = setFixture(w.client, "checkin-mirror-record-devnet").address;
  return send(w, [await I25.houseOpenIx(w.team, args as I.OpenArgs, { metric: record })]);
}

describe("the retired check-in mirror kind", () => {
  test("its number is kept: 6, between the graduation and the pool-price kinds", () => {
    expect([P.ReaderKind.DbcGraduated, KIND, P.ReaderKind.PoolPriceAverage]).toEqual([5, 6, 7]);
  });

  test("switched off, as by default: ReaderKindNotOpen", async () => {
    const w = await openingWorld();
    expect(DEFAULT_SWITCHES.kinds_enabled & BIT).toBe(0);
    expectError(await houseOpen(w), "ReaderKindNotOpen");
  });

  test("switched on in both masks, it is still refused at opening: no reader reads it", async () => {
    const w = await openingWorld();
    const switches = { ...DEFAULT_SWITCHES, kinds_enabled: DEFAULT_SWITCHES.kinds_enabled | BIT };
    expectOk(await send(w, [await I.setSwitchesIx(w.admin, switches)]));
    const limits = { ...DEFAULT_LIMITS, house_kinds: DEFAULT_LIMITS.house_kinds | BIT };
    expectOk(await send(w, [await I.setLimitsIx(w.admin, limits)]));
    expectError(await houseOpen(w), "ReaderKindNotOpen");
  });
});
