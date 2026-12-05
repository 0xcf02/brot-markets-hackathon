/**
 * Purpose: `validateOpenCampaign` against `user_open_campaign` on kinds 12 (`AmmLockedLpAtLeast`), 15 (`PepperGraduated`), 17 (`KaminoVaultFeesAtLeast`) and 18
 *          (`HubBurnedAtLeast`), each case fed to both from the same LiteSVM world (QUESTION-FORMATS-SPEC 1.0.8 sections 3.3, 6.1 and
 *          12): the formats gate (unset section, clear public bits, zero floor), each reader's account rows in the program's order
 *          (owner, size, discriminator, a byte past its range), the target met, too close or out of a u64's reach, a paused curve, and
 *          a vault that charges no performance fee. The accounts are the REAL captured ones (a devnet curve, a mainnet vault, the
 *          hub's burn state), EDITED where a test says so (both captured vaults charge no fee). Kind 16 is refused everywhere. Needs
 *          the SBF build with lane qp-b's readers. Filter: `bun test tests/ -t "kinds 15, 17 and 18 in the opening mirror"`.
 * Version: 0.1.0
 * Sprint:  54 (lane qw)
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";

import { errorName } from "@brot/sdk/read";

import type { BrotErrorName } from "../brot/errors";
import { openArgs, otherKind } from "../brot/opening";
import { version } from "../brot/p1-support";
import * as P from "../brot/program";
import { AMM, BURN, HAT, houseWorld, PEPPER, realValues, setHouse, VAULT } from "../brot/questions-house-kit";
import type { PoolsWorld } from "../brot/questions-pools-kit";
import { openPool } from "../brot/questions-pools-open";
import { fixtureBytes, setRawAccount } from "../brot/readers";
import { now } from "../brot/setup";
import { sdkVerdict } from "./open-parity";

const K = P.ReaderKind;
const TOP = (1n << 64n) - 1n;
const REAL = realValues();
const HUB = "7c5oPs9GvX8vrC5jVFketNx1ZLuPs7HeH8Qc4XJx7b7i" as Address;
const PEPPER_PROGRAM = "CDPwGWGWbAE8FL5f2oVdzfkTutrnsKJcAcgqWktC3dwZ" as Address;
const AMM_V1 = "Eo7WjKq67rjJQSZxS6z3YkapzY3eMj6Xy8X5EQVn5UaB" as Address;
const KAMINO_VAULTS = "KvauGMspG5k6rtzrqqn7WNn3oZdyKqLKwK2XWQ8FLjd" as Address;

type Ask = { kind: number; target: bigint; metric: Address; deadlineAt?: bigint };
const verdictName = (v: Awaited<ReturnType<typeof sdkVerdict>>) => (v.ok ? "accepted" : v.refusal.errorName);

/** One paid opening on both sides: the SDK's verdict from the world's accounts, then the program's from the same bytes. */
async function both(w: PoolsWorld, expected: BrotErrorName | "accepted", a: Ask) {
  const deadlineAt = a.deadlineAt ?? now(w.client) + 7n * P.DAY;
  const over = { ...otherKind(a.kind, a.target, { deadlineAt }), expectedParamsVersion: await version(w) };
  const sdk = await sdkVerdict(w, w.creator, openArgs(w, over), { metric: a.metric });
  const { sent } = await openPool(w, { ...a, deadlineAt, path: "paid" });
  const program = sent.ok ? "accepted" : (errorName(sent.code ?? -1) ?? `code ${sent.code}`);
  expect({ program, sdk: verdictName(sdk) }).toEqual({ program: expected, sdk: expected });
}

const amm = (w: PoolsWorld, expected: BrotErrorName | "accepted", over: Partial<Ask> = {}) =>
  both(w, expected, { kind: K.AmmLockedLpAtLeast, target: REAL.locked * 2n, metric: AMM, ...over });
const pepper = (w: PoolsWorld, expected: BrotErrorName | "accepted", over: Partial<Ask> = {}) =>
  both(w, expected, { kind: K.PepperGraduated, target: REAL.pepperSeed, metric: PEPPER, ...over });
const vault = (w: PoolsWorld, expected: BrotErrorName | "accepted", over: Partial<Ask> = {}) =>
  both(w, expected, { kind: K.KaminoVaultFeesAtLeast, target: 1_100n, metric: VAULT, ...over });
const hub = (w: PoolsWorld, expected: BrotErrorName | "accepted", over: Partial<Ask> = {}) =>
  both(w, expected, { kind: K.HubBurnedAtLeast, target: REAL.burned * 2n, metric: BURN, ...over });

describe("kinds 12, 15, 17 and 18 in the opening mirror", () => {
  test("the formats section unset, the public bits clear, the floor zero: the same refusals, kind by kind", async () => {
    const run = async (w: PoolsWorld, expected: BrotErrorName | "accepted") => {
      setHouse(w, { vault: { perf: 1_000n } });
      await amm(w, expected);
      await pepper(w, expected);
      await vault(w, expected);
      await hub(w, expected);
    };
    await run(await houseWorld({ formats: false }), "FormatsSectionUnset");
    await run(await houseWorld({ public: false }), "SourceNotPublic");
    await run(await houseWorld(), "accepted");
    // A zero floor on the kind's source (9, 11, 12) refuses the subject, the house's opening too.
    const zero = (index: number) => Array.from({ length: 14 }, (_, i) => (i === index ? 0 : 50_000));
    for (const [index, ask] of [
      [7, amm],
      [9, pepper],
      [11, vault],
      [12, hub],
    ] as const) {
      const w = await houseWorld({ floors: zero(index) });
      setHouse(w, { vault: { perf: 1_000n } });
      await ask(w, "SubjectBelowFloor");
    }
  });

  test("kind 12: the older AMM's owner, size and discriminator before a byte, then the target's three rows", async () => {
    const w = await houseWorld();
    await amm(w, "ReaderWrongOwner", { metric: PEPPER });
    await amm(w, "ReaderWrongOwner", { metric: BURN });
    const bytes = fixtureBytes("house-amm-pool-devnet");
    for (const copy of [bytes.slice(0, bytes.length - 8), new Uint8Array(bytes.length)]) {
      setRawAccount(w.client, AMM, copy, AMM_V1);
      await amm(w, "ReaderBadLayout");
    }
    setRawAccount(w.client, AMM, bytes, AMM_V1);
    // 1% of 774,596,669,241,483 is 7,745,966,692,414.83, rounded up: 7,745,966,692,415.
    const near = 7_745_966_692_415n;
    for (const target of [0n, -5n, REAL.locked]) await amm(w, "TargetAlreadyTouched", { target });
    await amm(w, "TargetTooClose", { target: REAL.locked + 1n });
    await amm(w, "TargetTooClose", { target: REAL.locked + near - 1n });
    await amm(w, "accepted", { target: REAL.locked + near });
    for (const target of [TOP + 1n, 1n << 100n]) await amm(w, "AnswerImpossibleAtBirth", { target });
    await amm(w, "accepted", { target: TOP });
  });

  test("kind 15: owner, size and discriminator before a byte, then a byte past its range", async () => {
    const w = await houseWorld();
    await pepper(w, "ReaderWrongOwner", { metric: VAULT });
    await pepper(w, "ReaderWrongOwner", { metric: BURN });
    const bytes = fixtureBytes("house-pepper-curve-devnet-a");
    const put = (copy: Uint8Array) => setRawAccount(w.client, PEPPER, copy, PEPPER_PROGRAM);
    const longer = new Uint8Array(bytes.length + 8);
    longer.set(bytes);
    for (const copy of [bytes.slice(0, bytes.length - 8), longer, new Uint8Array(bytes.length)]) {
      put(copy);
      await pepper(w, "ReaderBadLayout");
    }
    put(bytes);
    setHouse(w, { curve: { phase: 3 } });
    await pepper(w, "ReaderBadLayout");
    setHouse(w, { curve: { paused: 2 } });
    await pepper(w, "ReaderBadLayout");
    // The layout before the target: a bad byte with a wrong target is still the layout's.
    await pepper(w, "ReaderBadLayout", { target: REAL.pepperSeed + 1n });
    setHouse(w, {});
    await pepper(w, "accepted");
  });

  test("kind 15: the target is the threshold, then a completed curve, a paused one, and a tenth of the threshold still to come", async () => {
    const w = await houseWorld();
    for (const target of [0n, -5n, REAL.pepperSeed - 1n, REAL.pepperSeed + 1n, TOP + 1n])
      await pepper(w, "TargetNotThreshold", { target });
    // The threshold before the touched curve, the touched curve before the pause, the pause before the distance.
    setHouse(w, { curve: { phase: 1 } });
    await pepper(w, "TargetNotThreshold", { target: REAL.pepperSeed + 1n });
    await pepper(w, "TargetAlreadyTouched");
    setHouse(w, { curve: { phase: 2, stamp: 1_700_000_000n } });
    await pepper(w, "TargetAlreadyTouched");
    setHouse(w, { curve: { paused: 1, real: REAL.pepperSeed - 5n } });
    await pepper(w, "AnswerImpossibleAtBirth");
    // 10% of 24 SOL is 2.4 SOL: missing 2.4 SOL less one lamport is too close, exactly 2.4 SOL is not.
    const tenth = REAL.pepperSeed / 10n;
    setHouse(w, { curve: { real: REAL.pepperSeed - tenth + 1n } });
    await pepper(w, "TargetTooClose");
    setHouse(w, { curve: { real: REAL.pepperSeed - tenth } });
    await pepper(w, "accepted");
    setHouse(w, { curve: { real: REAL.pepperSeed } });
    await pepper(w, "TargetTooClose");
  });

  test("kind 17: owner, size and discriminator, a vault that charges no performance fee, then the target's three rows", async () => {
    const w = await houseWorld();
    setHouse(w, { vault: { perf: 1_000n } });
    await vault(w, "ReaderWrongOwner", { metric: PEPPER });
    await vault(w, "ReaderWrongOwner", { metric: BURN });
    const bytes = fixtureBytes("house-kamino-vault-mainnet-a");
    const put = (copy: Uint8Array) => setRawAccount(w.client, VAULT, copy, KAMINO_VAULTS);
    for (const copy of [bytes.slice(0, bytes.length - 8), new Uint8Array(bytes.length)]) {
      put(copy);
      await vault(w, "ReaderBadLayout");
    }
    // A vault that charges nothing is a NO from the start: after the layout, before the target's rows (a target of 0 and a met one).
    setHouse(w, { vault: { bps: 0n, perf: 1_000n } });
    for (const target of [1_100n, 0n, 1_000n]) await vault(w, "AnswerImpossibleAtBirth", { target });
    // 1% of 1,000 units is 10: the last unit short is too close; the counter's whole units floor its 60-bit fraction.
    setHouse(w, { vault: { perf: 1_000n } });
    for (const target of [0n, -5n, 1_000n]) await vault(w, "TargetAlreadyTouched", { target });
    await vault(w, "TargetTooClose", { target: 1_001n });
    await vault(w, "TargetTooClose", { target: 1_009n });
    await vault(w, "accepted", { target: 1_010n });
    setHouse(w, { vault: { sf: (1_000n << 60n) + ((1n << 60n) - 1n) } });
    await vault(w, "TargetAlreadyTouched", { target: 1_000n });
    await vault(w, "accepted", { target: 1_011n });
    // A counter at zero asks one unit, at least; a u64's top is the last target any counter holds.
    setHouse(w, { vault: { perf: 0n } });
    await vault(w, "accepted", { target: 1n });
    await vault(w, "AnswerImpossibleAtBirth", { target: TOP + 1n });
    await vault(w, "AnswerImpossibleAtBirth", { target: 1n << 100n });
    await vault(w, "accepted", { target: TOP });
    expect(HAT.vaultBps).toBe(256);
  });

  test("kind 18: owner, size and discriminator, then the target met, too close and out of a u64's reach", async () => {
    const w = await houseWorld();
    await hub(w, "ReaderWrongOwner", { metric: PEPPER });
    await hub(w, "ReaderWrongOwner", { metric: VAULT });
    const bytes = fixtureBytes("house-hub-burnstate-devnet");
    for (const copy of [bytes.slice(0, bytes.length - 8), new Uint8Array(bytes.length)]) {
      setRawAccount(w.client, BURN, copy, HUB);
      await hub(w, "ReaderBadLayout");
    }
    setRawAccount(w.client, BURN, bytes, HUB);
    // 1% of 1,041,309,158,027 is 10,413,091,580.27, rounded up: 10,413,091,581.
    const near = 10_413_091_581n;
    for (const target of [0n, -5n, REAL.burned]) await hub(w, "TargetAlreadyTouched", { target });
    await hub(w, "TargetTooClose", { target: REAL.burned + 1n });
    await hub(w, "TargetTooClose", { target: REAL.burned + near - 1n });
    await hub(w, "accepted", { target: REAL.burned + near });
    for (const target of [TOP + 1n, 1n << 100n]) await hub(w, "AnswerImpossibleAtBirth", { target });
    await hub(w, "accepted", { target: TOP });
  });

  test("kind 16 is closed: with its bit on, the program still refuses it at the reader's step, and so does the SDK", async () => {
    const w = await houseWorld();
    await both(w, "ReaderKindNotOpen", { kind: K.KaminoReserveFeesAtLeast, target: 1_000n, metric: VAULT });
  });
});
