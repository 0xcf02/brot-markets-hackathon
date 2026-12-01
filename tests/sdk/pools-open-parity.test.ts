/**
 * Purpose: `validateOpenCampaign` against `user_open_campaign` on kinds 11 (`DammV2FeesAtLeast`), 13 (`ClmmFeesAtLeast`) and 14
 *          (`DbcGraduatedWithin`), each case fed to both from the same LiteSVM world (QUESTION-FORMATS-SPEC 1.0.6 sections 3.3,
 *          6.1 and 12): the reader's own account rows in the program's order (owner, size, discriminator, wrapped-SOL side, the
 *          fee mode), the target met, too close or out of a u64's reach, the formats section unset, the public bits clear and the
 *          floor zero, and kind 14's config rows, launch, window, completion and distance. Pools are the REAL captured bytes
 *          (DAMM v2's two pools, Raydium's CLMM pool re-owned to its devnet program, a DBC pool edited into a time-launched
 *          curve), EDITED where a test says so. Needs the SBF build (the devnet one). Filter: `bun test tests/ -t "kinds 11, 13 and 14"`.
 * Version: 0.1.0
 * Sprint:  54 (lane qw)
 *
 * Kind 14's deadline: Sprint 53's binary takes a deadline from the window's end to 300 s after it; Sprint 54's rule (lane qp-b) is the
 * end alone, and the SDK mirrors that one. Every case here puts the deadline AT the end, where both agree; the row between
 * (end + 1 to end + 299) is the SDK's own test below and has no parity until lane qp-b's binary is merged.
 */
import { describe, expect, test } from "bun:test";
import { address, type Address } from "@solana/kit";

import { errorName } from "@brot/sdk/read";

import type { BrotErrorName } from "../brot/errors";
import { openArgs, otherKind } from "../brot/opening";
import { version } from "../brot/p1-support";
import * as P from "../brot/program";
import {
  AT,
  CLMM_POOL,
  DAMM_POOL,
  DBC_CONFIG,
  DBC_POOL,
  METRIC,
  poolsWorld,
  REAL,
  setPools,
  type PoolsWorld,
} from "../brot/questions-pools-kit";
import { openPool } from "../brot/questions-pools-open";
import { FIXTURES, fixtureBytes, setFixture, setRawAccount } from "../brot/readers";
import { now } from "../brot/setup";
import { sdkVerdict } from "./open-parity";

const K = P.ReaderKind;
const TOP = (1n << 64n) - 1n;
const DAMM_PROGRAM = address(FIXTURES["damm-sol-usdc"]!.owner);
const RAYDIUM_DEVNET = address("devi51mZmdwUJGU9hjN27vEz64Gps7uUefqxg27EAtH");
const FT8FD9 = address(FIXTURES["damm-ft8fd9"]!.address);
const MAINNET_CLMM = address("CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK");
const DAMM_TARGET = REAL.dammProtocolA + 17n * P.SOL;
const CLMM_TARGET = REAL.clmmFees0 + 300n * P.SOL;
const THRESHOLD = 85n * P.SOL;

type Ask = { kind: number; target: bigint; deadlineAt: bigint; metric?: Address; config?: Address | false };

/** The window's end of kind 14 for `window` seconds, the deadline Sprint 54's rule asks. */
const endOf = (w: PoolsWorld, window: bigint) => w.launch + window;
const verdictName = (v: Awaited<ReturnType<typeof sdkVerdict>>) => (v.ok ? "accepted" : v.refusal.errorName);

/** One paid opening on both sides: the SDK's verdict from the world's accounts, then the program's from the same bytes. */
async function both(w: PoolsWorld, expected: BrotErrorName | "accepted", a: Ask) {
  const metric = a.metric ?? METRIC[a.kind]!;
  const config = a.kind === K.DbcGraduatedWithin && a.config !== false ? (a.config ?? DBC_CONFIG) : undefined;
  const over = {
    ...otherKind(a.kind, a.target, { deadlineAt: a.deadlineAt }),
    expectedParamsVersion: await version(w),
  };
  const sdk = await sdkVerdict(w, w.creator, openArgs(w, over), { metric, curveConfig: config });
  const { sent } = await openPool(w, { ...a, path: "paid" });
  const program = sent.ok ? "accepted" : (errorName(sent.code ?? -1) ?? `code ${sent.code}`);
  expect({ program, sdk: verdictName(sdk) }).toEqual({ program: expected, sdk: expected });
}

const damm = (w: PoolsWorld, expected: BrotErrorName | "accepted", over: Partial<Ask> = {}) =>
  both(w, expected, {
    kind: K.DammV2FeesAtLeast,
    target: DAMM_TARGET,
    deadlineAt: now(w.client) + 7n * P.DAY,
    ...over,
  });
const clmm = (w: PoolsWorld, expected: BrotErrorName | "accepted", over: Partial<Ask> = {}) =>
  both(w, expected, { kind: K.ClmmFeesAtLeast, target: CLMM_TARGET, deadlineAt: now(w.client) + 7n * P.DAY, ...over });
const within = (w: PoolsWorld, expected: BrotErrorName | "accepted", window: bigint, over: Partial<Ask> = {}) =>
  both(w, expected, { kind: K.DbcGraduatedWithin, target: window, deadlineAt: endOf(w, window), ...over });

describe("kinds 11, 13 and 14 in the opening mirror", () => {
  test("the formats section unset, the public bits clear, the floor zero: the same refusals, kind by kind", async () => {
    const unset = await poolsWorld({ formats: false });
    await damm(unset, "FormatsSectionUnset");
    await clmm(unset, "FormatsSectionUnset");
    await within(unset, "FormatsSectionUnset", 3_600n);
    const closed = await poolsWorld({ public: false });
    await damm(closed, "SourceNotPublic");
    await clmm(closed, "SourceNotPublic");
    await within(closed, "SourceNotPublic", 3_600n);
    const open = await poolsWorld();
    await damm(open, "accepted");
    await clmm(open, "accepted");
    await within(open, "accepted", 3_600n);
    // A zero floor on the kind's source refuses the subject (`SubjectBelowFloor`), the house's opening too: sources 6, 8 and 5.
    const floors = [0, 0, 0, 50_000, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    const zero = await poolsWorld({ floors });
    await damm(zero, "SubjectBelowFloor");
    await clmm(zero, "SubjectBelowFloor");
    await within(zero, "SubjectBelowFloor", 3_600n);
  });

  test("kind 11: owner, size and discriminator before a byte, no wrapped-SOL side, and the mode of a pool whose SOL is token A", async () => {
    const w = await poolsWorld();
    await damm(w, "ReaderWrongOwner", { metric: CLMM_POOL });
    const bytes = fixtureBytes("damm-sol-usdc");
    const put = (copy: Uint8Array) => setRawAccount(w.client, DAMM_POOL, copy, DAMM_PROGRAM);
    const longer = new Uint8Array(bytes.length + 8);
    longer.set(bytes);
    for (const copy of [bytes.slice(0, bytes.length - 8), longer, new Uint8Array(bytes.length)]) {
      put(copy);
      await damm(w, "ReaderBadLayout");
    }
    put(bytes);
    setFixture(w.client, "damm-sol-usdc", { mutate: (data) => data.fill(7, 168, 232) });
    await damm(w, "PoolHasNoSolSide");
    // The SOL side before the mode, the mode before the target.
    setFixture(w.client, "damm-sol-usdc", {
      mutate: (data) => (data.fill(7, 168, 232), (data[AT.collectFeeMode] = 1)),
    });
    await damm(w, "PoolHasNoSolSide");
    setFixture(w.client, "damm-sol-usdc", { mutate: (data) => (data[AT.collectFeeMode] = 1) });
    await damm(w, "AnswerImpossibleAtBirth", { target: 0n });
    await damm(w, "AnswerImpossibleAtBirth");
    setFixture(w.client, "damm-ft8fd9");
    await damm(w, "AnswerImpossibleAtBirth", { metric: FT8FD9, target: 17n * P.SOL });
    setFixture(w.client, "damm-sol-usdc", { mutate: (data) => (data[AT.collectFeeMode] = 0) });
    await damm(w, "accepted");
  });

  test("kinds 11 and 13: the target met, the minimum distance's last unit, and a target no u64 counter holds", async () => {
    const w = await poolsWorld();
    // 1% of 461,079,529,385 is 4,610,795,293.85, rounded up: 4,610,795,294.
    const near = 4_610_795_294n;
    for (const target of [0n, -5n, REAL.dammProtocolA]) await damm(w, "TargetAlreadyTouched", { target });
    await damm(w, "TargetTooClose", { target: REAL.dammProtocolA + 1n });
    await damm(w, "TargetTooClose", { target: REAL.dammProtocolA + near - 1n });
    await damm(w, "accepted", { target: REAL.dammProtocolA + near });
    // 1% of 27,787,021,622,565 is 277,870,216,225.65, rounded up: 277,870,216,226.
    const clmmNear = 277_870_216_226n;
    for (const target of [0n, -5n, REAL.clmmFees0]) await clmm(w, "TargetAlreadyTouched", { target });
    await clmm(w, "TargetTooClose", { target: REAL.clmmFees0 + clmmNear - 1n });
    await clmm(w, "accepted", { target: REAL.clmmFees0 + clmmNear });
    // A u64's top: the last target either counter reaches, then the first that no pool ever holds.
    for (const target of [TOP + 1n, TOP + 5n, 1n << 100n]) {
      await damm(w, "AnswerImpossibleAtBirth", { target });
      await clmm(w, "AnswerImpossibleAtBirth", { target });
    }
    await damm(w, "accepted", { target: TOP });
    await clmm(w, "accepted", { target: TOP });
    // The reach before row 3: a counter near the top and a target in row 3's gap past `u64::MAX`.
    setPools(w, { damm: TOP - 1_000n });
    await damm(w, "AnswerImpossibleAtBirth", { target: TOP + 1n });
    await damm(w, "TargetTooClose", { target: TOP });
  });

  test("kind 13: Raydium's devnet program only, then size, discriminator and no wrapped-SOL side", async () => {
    const w = await poolsWorld();
    await clmm(w, "ReaderWrongOwner", { metric: DAMM_POOL });
    for (const owner of [MAINNET_CLMM, address("HpNfyc2Saw7RKkQd8nEL4khUcuPhQ7WwY1B2qjx8jxFq")]) {
      setFixture(w.client, "pool-clmm-sol-usdc", { owner });
      await clmm(w, "ReaderWrongOwner");
    }
    const bytes = fixtureBytes("pool-clmm-sol-usdc");
    for (const copy of [bytes.slice(0, bytes.length - 8), new Uint8Array(bytes.length)]) {
      setRawAccount(w.client, CLMM_POOL, copy, RAYDIUM_DEVNET);
      await clmm(w, "ReaderBadLayout");
    }
    setFixture(w.client, "pool-clmm-sol-usdc", { owner: RAYDIUM_DEVNET, mutate: (data) => data.fill(7, 73, 137) });
    await clmm(w, "PoolHasNoSolSide");
  });

  test("kind 14: the pool, the config's rows in order, then a launch set by time", async () => {
    const w = await poolsWorld();
    const copy = address("Bgb8nrJmpYmK3HVyKT3ymEtQF5tTLfVTdKVc8dVjwhk3");
    await within(w, "ReaderWrongOwner", 3_600n, { metric: DAMM_POOL });
    await within(w, "CurveConfigMismatch", 3_600n, { config: copy });
    setFixture(w.client, "dbc-config-85sol", { mutate: (data) => data.fill(9, 8, 40) });
    await within(w, "CurveNotInSol", 3_600n);
    setFixture(w.client, "dbc-config-85sol", { mutate: (data) => (data[AT.activationType] = 1) });
    setFixture(w.client, "dbc-config-85sol", {
      mutate: (data) => new DataView(data.buffer).setBigUint64(264, P.SOL / 2n, true),
    });
    await within(w, "CurveTooSmall", 3_600n);
    setFixture(w.client, "dbc-config-85sol", { mutate: (data) => (data[AT.activationType] = 1) });
    // The Sprint 53 fixture's config holds 0 at byte 234 (a slot-launched curve): the one row that needs the edit undone.
    setFixture(w.client, "dbc-config-85sol", { mutate: (data) => (data[AT.activationType] = 0) });
    await within(w, "CurveStartsBySlot", 3_600n);
    setFixture(w.client, "dbc-config-85sol", { mutate: (data) => (data[AT.activationType] = 1) });
    await within(w, "accepted", 3_600n);
  });

  test("kind 14: the launch, the window's bounds, the curve's completion, the window over and the distance", async () => {
    const w = await poolsWorld();
    // A slot where a clock time belongs: below 1.6e9 (`ReaderBadLayout`); and before the window's bounds.
    setPools(w, { dbc: { launch: 400_000_000n } });
    await within(w, "ReaderBadLayout", 3_600n, { deadlineAt: now(w.client) + 3_600n });
    setPools(w, {});
    await within(w, "WindowOutOfRange", 59n, { deadlineAt: now(w.client) + 3_600n });
    await within(w, "WindowOutOfRange", 31_536_001n, { deadlineAt: now(w.client) + 3_600n });
    // The window over: a launch long ago puts the end, and so the deadline, in the past, which the schedule refuses first
    // (`DurationTooShort`): with the deadline AT the end, `AnswerImpossibleAtBirth` is never reached through an opening.
    setPools(w, { dbc: { launch: now(w.client) - 7_200n } });
    await within(w, "DurationTooShort", 3_600n, { deadlineAt: now(w.client) - 3_600n });
    // Completed (TargetAlreadyTouched) before the window's end, whatever it stamped.
    setPools(w, { dbc: { launch: w.launch, graduatedAt: w.launch + 60n } });
    await within(w, "TargetAlreadyTouched", 3_600n);
    // 76.5 SOL raised of 85 is the first that is too close; one lamport less opens.
    setPools(w, { dbc: { launch: w.launch, raised: THRESHOLD - 8_500_000_000n + 1n } });
    await within(w, "TargetTooClose", 3_600n);
    setPools(w, { dbc: { launch: w.launch, raised: THRESHOLD - 8_500_000_000n } });
    await within(w, "accepted", 3_600n);
  });

  test("kind 14: a deadline before the window's end is WindowOutOfRange on both sides; after it, only the SDK refuses (Sprint 54's rule)", async () => {
    const w = await poolsWorld();
    await within(w, "WindowOutOfRange", 3_600n, { deadlineAt: endOf(w, 3_600n) - 1n });
    // The SDK alone: the end plus one second to 299 (Sprint 53's binary accepts it; lane qp-b's refuses it).
    const sdk = async (deadlineAt: bigint) => {
      const over = {
        ...otherKind(K.DbcGraduatedWithin, 3_600n, { deadlineAt }),
        expectedParamsVersion: await version(w),
      };
      const slots = { metric: DBC_POOL, curveConfig: DBC_CONFIG };
      return verdictName(await sdkVerdict(w, w.creator, openArgs(w, over), slots));
    };
    expect(await sdk(endOf(w, 3_600n))).toBe("accepted");
    for (const late of [1n, 150n, 299n, 300n]) expect(await sdk(endOf(w, 3_600n) + late)).toBe("WindowOutOfRange");
  });
});
