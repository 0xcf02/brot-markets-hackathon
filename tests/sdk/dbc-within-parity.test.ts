/**
 * Purpose: kind 14 (`DbcGraduatedWithin`) in the opening mirror where two rows hold at once and where one row was held by no case
 *          (Sprint 54 differential L4): `validateDbcWithin` against `dbc_within.rs` on the same LiteSVM world. The order the program
 *          runs: the pool's owner, size, discriminator and kind (`CurveHasTransferHook`, a stage past 3 `ReaderBadLayout`), the config's
 *          address, owner, size and discriminator, then the window (`WindowOutOfRange`, `MathOverflow` on the end), `TargetAlreadyTouched`,
 *          `AnswerImpossibleAtBirth` (the window over), the deadline that is not the end (`WindowOutOfRange`), then `TargetTooClose`. Each case
 *          holds two refusals and says which one both sides give. Needs the SBF build with lane qp-b's readers.
 *          Filter: `bun test tests/ -t "kind 14 in the opening mirror"`.
 * Version: 0.1.0
 * Sprint:  54 (lane qw, fix round)
 */
import { describe, test } from "bun:test";
import { address, type Address } from "@solana/kit";

import type { BrotErrorName } from "../brot/errors";
import * as P from "../brot/program";
import { AT, DBC_CONFIG, DBC_POOL, poolsWorld, setPools, type PoolsWorld } from "../brot/questions-pools-kit";
import { FIXTURES, fixtureBytes, setFixture, setRawAccount } from "../brot/readers";
import { now } from "../brot/setup";
import { both, endOf, type Ask } from "./pools-open-both";

const K = P.ReaderKind;
const THRESHOLD = 85n * P.SOL;
const I64_MAX = (1n << 63n) - 1n;
const DBC_PROGRAM = address(FIXTURES["dbc-config-85sol"]!.owner);

const within = (w: PoolsWorld, expected: BrotErrorName | "accepted", window: bigint, over: Partial<Ask> = {}) =>
  both(w, expected, { kind: K.DbcGraduatedWithin, target: window, deadlineAt: endOf(w, window), ...over });
const config = (w: PoolsWorld, change: (data: Uint8Array) => void, owner?: Address) =>
  setFixture(w.client, "dbc-config-85sol", { mutate: change, ...(owner ? { owner } : {}) });
const setConfigBytes = (w: PoolsWorld, bytes: Uint8Array) => setRawAccount(w.client, DBC_CONFIG, bytes, DBC_PROGRAM);

describe("kind 14 in the opening mirror: two refusals at once, the rows no case held", () => {
  test("the window's bounds come before a completed curve, a completed curve before a deadline that is not the end", async () => {
    const w = await poolsWorld();
    const soon = now(w.client) + 3_600n;
    setPools(w, { dbc: { launch: w.launch, graduatedAt: w.launch + 60n } });
    await within(w, "WindowOutOfRange", 59n, { deadlineAt: soon });
    await within(w, "WindowOutOfRange", 31_536_001n, { deadlineAt: soon });
    await within(w, "TargetAlreadyTouched", 3_600n, { deadlineAt: endOf(w, 3_600n) - 1n });
    await within(w, "TargetAlreadyTouched", 3_600n);
  });

  test("a deadline that is not the end comes before a curve too close to its threshold; the window over comes before both", async () => {
    const w = await poolsWorld();
    setPools(w, { dbc: { launch: w.launch, raised: THRESHOLD - 8_500_000_000n + 1n } });
    await within(w, "WindowOutOfRange", 3_600n, { deadlineAt: endOf(w, 3_600n) - 1n });
    await within(w, "WindowOutOfRange", 3_600n, { deadlineAt: endOf(w, 3_600n) + 300n });
    await within(w, "TargetTooClose", 3_600n);
    // The window over, still no deadline at the end: the end is not in the future, a NO from the start (reachable once the deadline is not the end).
    setPools(w, { dbc: { launch: now(w.client) - 7_200n, raised: THRESHOLD - 8_500_000_000n + 1n } });
    await within(w, "AnswerImpossibleAtBirth", 3_600n, { deadlineAt: now(w.client) + 7n * P.DAY });
  });

  test("the end of the window past an i64 is MathOverflow, before the completed curve and the deadline", async () => {
    const w = await poolsWorld();
    const deadlineAt = now(w.client) + 7n * P.DAY;
    setPools(w, { dbc: { launch: I64_MAX } });
    await within(w, "MathOverflow", 3_600n, { deadlineAt });
    setPools(w, { dbc: { launch: I64_MAX, graduatedAt: 1_700_000_000n } });
    await within(w, "MathOverflow", 3_600n, { deadlineAt });
  });

  test("a transfer-hook curve, and a stage byte past 3, are refused before the config is read", async () => {
    const w = await poolsWorld();
    setFixture(w.client, "dbc-hook-pool", { at: DBC_POOL });
    await within(w, "CurveHasTransferHook", 3_600n);
    // The hook is found before the config's own rows: a config that would be refused changes nothing.
    config(w, (data) => data.fill(9, 8, 40));
    await within(w, "CurveHasTransferHook", 3_600n);
    setFixture(w.client, "dbc-config-85sol");
    setPools(w, {});
    for (const stage of [4, 5, 255]) {
      setFixture(w.client, "dbc-pool-stage0", {
        mutate: (data, view) => {
          view.setBigUint64(AT.activation, w.launch, true);
          data[AT.stage] = stage;
        },
      });
      await within(w, "ReaderBadLayout", 3_600n);
    }
    setPools(w, {});
    await within(w, "accepted", 3_600n);
  });

  test("the config's own account: another owner, a size that is not its own, a discriminator that is not its own", async () => {
    const w = await poolsWorld();
    const bytes = fixtureBytes("dbc-config-85sol");
    bytes[AT.activationType] = 1; // the captured mainnet config starts by slot; the world holds it launched by time
    // The program the pool pointed at is the config's owner too: any other is the reader's wrong owner.
    setRawAccount(w.client, DBC_CONFIG, bytes, address(FIXTURES["damm-sol-usdc"]!.owner));
    await within(w, "ReaderWrongOwner", 3_600n);
    for (const copy of [
      bytes.slice(0, bytes.length - 8),
      Uint8Array.from([...bytes, 0]),
      new Uint8Array(bytes.length),
    ]) {
      setConfigBytes(w, copy);
      await within(w, "ReaderBadLayout", 3_600n);
    }
    const flipped = bytes.slice();
    flipped[0] ^= 1;
    setConfigBytes(w, flipped);
    await within(w, "ReaderBadLayout", 3_600n);
    setConfigBytes(w, bytes);
    await within(w, "accepted", 3_600n);
  });
});
