/**
 * Purpose: the readers of kinds 11 and 13 on the binary in LiteSVM (QUESTION-FORMATS-SPEC sections 3.2 and 6.0; Sprint 53): owner,
 *          size and discriminator before any byte (each its own refusal), the pool with no SOL side, the target reached or too
 *          close, a target no u64 counter can reach and a DAMM pool whose SOL counter can never move (both `AnswerImpossibleAtBirth`,
 *          red team M4), Raydium's devnet program as the one CLMM owner, and each adjacent pair of rows broken at once to pin the
 *          order. Pools are REAL mainnet bytes (a DAMM v2 pool, Raydium's CLMM pool RE-OWNED to the devnet program), EDITED where a
 *          test name says so. Needs the SBF build (the devnet one). Filter: `bun test tests/ -t "the readers' rows"`.
 * Version: 0.2.0 (Sprint 54's fix round: the captured pools under their own programs, kind 13's open_time; 0.1.0)
 * Sprint:  53 (kinds 11 to 14 and the house demonstrations)
 */
import { describe, test } from "bun:test";
import { address } from "@solana/kit";

import * as P from "./program";
import { AT, CLMM_POOL, DAMM_POOL, poolsWorld, REAL, type PoolsWorld } from "./questions-pools-kit";
import { openPool } from "./questions-pools-open";
import { FIXTURES, fixtureBytes, setFixture, setRawAccount } from "./readers";
import { expectError, expectOk, now } from "./setup";

const K = P.ReaderKind;
const DAMM_PROGRAM = address(FIXTURES["damm-sol-usdc"]!.owner);
const RAYDIUM_DEVNET = address("devi51mZmdwUJGU9hjN27vEz64Gps7uUefqxg27EAtH");
const PANCAKE = address("HpNfyc2Saw7RKkQd8nEL4khUcuPhQ7WwY1B2qjx8jxFq");
const STABBLE = address("6dMXqGZ3ga2dikrYS9ovDXgHGh5RUsb2RTUj6hrQXhk6");
const RAYDIUM_MAINNET = address("CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK");
const FT8FD9 = address(FIXTURES["damm-ft8fd9"]!.address);
const TOP = (1n << 64n) - 1n;
const CLMM_FEES = REAL.clmmFees0 + 300n * P.SOL;

describe("kinds 11 and 13: the readers' rows on the binary", () => {
  const ask = (w: PoolsWorld, kind: number, over: Record<string, unknown> = {}) => ({
    kind,
    target: kind === K.DammV2FeesAtLeast ? REAL.dammProtocolA + 17n * P.SOL : CLMM_FEES,
    deadlineAt: now(w.client) + 7n * P.DAY,
    ...over,
  });
  const damm = (w: PoolsWorld, over: Record<string, unknown> = {}) => openPool(w, ask(w, K.DammV2FeesAtLeast, over));
  const clmm = (w: PoolsWorld, over: Record<string, unknown> = {}) => openPool(w, ask(w, K.ClmmFeesAtLeast, over));

  test("owner, then size, then discriminator, before any byte: each of the two readers refuses its own account's EDITED wrong copy", async () => {
    const w = await poolsWorld();
    expectError((await damm(w, { metric: CLMM_POOL })).sent, "ReaderWrongOwner");
    expectError((await clmm(w, { metric: DAMM_POOL })).sent, "ReaderWrongOwner");
    const dammBytes = fixtureBytes("damm-sol-usdc");
    const clmmBytes = fixtureBytes("pool-clmm-sol-usdc");
    const put = (name: "damm" | "clmm", bytes: Uint8Array) =>
      name === "damm"
        ? setRawAccount(w.client, DAMM_POOL, bytes, DAMM_PROGRAM)
        : setRawAccount(w.client, CLMM_POOL, bytes, RAYDIUM_DEVNET);
    for (const [name, bytes] of [
      ["damm", dammBytes],
      ["clmm", clmmBytes],
    ] as const) {
      const open = () => (name === "damm" ? damm(w) : clmm(w));
      const longer = new Uint8Array(bytes.length + 8);
      longer.set(bytes);
      for (const copy of [bytes.slice(0, bytes.length - 8), longer, new Uint8Array(bytes.length)]) {
        put(name, copy);
        expectError((await open()).sent, "ReaderBadLayout");
      }
      const wrongType = bytes.slice();
      wrongType[0] ^= 1;
      put(name, wrongType);
      expectError((await open()).sent, "ReaderBadLayout");
    }
  });

  test("kind 13 accepts Raydium's devnet program, PancakeSwap's and Stabble's (the pool RE-OWNED to each); Raydium's mainnet owner is ReaderWrongOwner", async () => {
    const w = await poolsWorld();
    expectOk((await clmm(w)).sent);
    // One question per owner (the same pool, deadline and target would be a DuplicateQuestion), each target past the distance.
    for (const [i, owner] of [PANCAKE, STABBLE].entries()) {
      setFixture(w.client, "pool-clmm-sol-usdc", { owner });
      expectOk((await clmm(w, { target: CLMM_FEES + BigInt(i + 1) })).sent);
    }
    setFixture(w.client, "pool-clmm-sol-usdc", { owner: RAYDIUM_MAINNET });
    expectError((await clmm(w)).sent, "ReaderWrongOwner");
  });

  test("kind 13 opens on PancakeSwap's and Stabble's captured pools under their OWN programs, unedited", async () => {
    const w = await poolsWorld();
    // Each capture at its own address and owner (no re-owning): fresh devnet pools hold zero, Stabble's mainnet pool real fees.
    for (const [name, counter] of [
      ["house-clmm-pancakeswap-devnet", 0n],
      ["house-clmm-stabble-mainnet", 3_165_499n],
    ] as const) {
      const pool = setFixture(w.client, name);
      expectOk((await clmm(w, { metric: pool.address, target: counter + 1_000_000_000n })).sent);
    }
  });

  test("kind 13: a Raydium pool that opens after the deadline is AnswerImpossibleAtBirth, at the deadline it opens (open_time EDITED at 1,080)", async () => {
    const w = await poolsWorld();
    const deadlineAt = now(w.client) + 7n * P.DAY;
    const opensAt = (unix: bigint) =>
      setFixture(w.client, "pool-clmm-sol-usdc", {
        owner: RAYDIUM_DEVNET,
        mutate: (data, view) => view.setBigUint64(1_080, unix, true),
      });
    opensAt(BigInt(deadlineAt) + 1n);
    expectError((await clmm(w, { deadlineAt })).sent, "AnswerImpossibleAtBirth");
    opensAt(BigInt(deadlineAt));
    expectOk((await clmm(w, { deadlineAt })).sent);
  });

  test("a pool with its mints EDITED to no wrapped-SOL side is PoolHasNoSolSide, in kind 11 (mints at 168 to 231) and kind 13 (73 to 136)", async () => {
    const w = await poolsWorld();
    setFixture(w.client, "damm-sol-usdc", { mutate: (data) => data.fill(7, 168, 232) });
    expectError((await damm(w)).sent, "PoolHasNoSolSide");
    setFixture(w.client, "pool-clmm-sol-usdc", { owner: RAYDIUM_DEVNET, mutate: (data) => data.fill(7, 73, 137) });
    expectError((await clmm(w)).sent, "PoolHasNoSolSide");
  });

  test("the target reached or too close: TargetAlreadyTouched and TargetTooClose, in kinds 11 and 13", async () => {
    const w = await poolsWorld();
    expectError((await damm(w, { target: REAL.dammProtocolA })).sent, "TargetAlreadyTouched");
    expectError((await damm(w, { target: REAL.dammProtocolA + 1n })).sent, "TargetTooClose");
    expectError((await clmm(w, { target: REAL.clmmFees0 })).sent, "TargetAlreadyTouched");
    expectError((await clmm(w, { target: REAL.clmmFees0 + 1n })).sent, "TargetTooClose");
  });

  test("a target above what a u64 counter can hold is AnswerImpossibleAtBirth: NO at birth, never opened (kinds 11 and 13)", async () => {
    const w = await poolsWorld();
    for (const target of [TOP + 1n, TOP + 5n, 1n << 100n]) {
      expectError((await damm(w, { target })).sent, "AnswerImpossibleAtBirth");
      expectError((await clmm(w, { target })).sent, "AnswerImpossibleAtBirth");
    }
    expectOk((await damm(w, { target: TOP })).sent);
    expectOk((await clmm(w, { target: TOP })).sent);
  });

  test("a DAMM pool that books no fee in its SOL token A is AnswerImpossibleAtBirth: the real Ft8FD9 pool, and damm-sol-usdc with its mode byte EDITED", async () => {
    const w = await poolsWorld();
    // The real pool: SOL is token A, `collect_fee_mode` 1, 245 positions, its A counter 0 beside 1,489,165,508 in B.
    setFixture(w.client, "damm-ft8fd9");
    for (const target of [1n, 17n * P.SOL])
      expectError((await damm(w, { metric: FT8FD9, target })).sent, "AnswerImpossibleAtBirth");
    // The same pool as damm-sol-usdc (SOL is A) under a mode other than 0 (EDITED byte 484): never booked in A.
    for (const mode of [1, 2, 3]) {
      setFixture(w.client, "damm-sol-usdc", { mutate: (data) => (data[AT.collectFeeMode] = mode) });
      expectError((await damm(w)).sent, "AnswerImpossibleAtBirth");
    }
    setFixture(w.client, "damm-sol-usdc", { mutate: (data) => (data[AT.collectFeeMode] = 0) });
    expectOk((await damm(w)).sent);
  });

  test("two rules broken at once pin the order of the readers' rows: owner, size, SOL side, the mode, then the target", async () => {
    const w = await poolsWorld();
    // The owner before the size: another program's account AND a short copy.
    setRawAccount(w.client, CLMM_POOL, fixtureBytes("pool-clmm-sol-usdc").slice(0, 100), DAMM_PROGRAM);
    expectError((await clmm(w)).sent, "ReaderWrongOwner");
    // The size before the SOL side: a short copy of a pool with no wrapped SOL (zeros).
    setRawAccount(w.client, DAMM_POOL, new Uint8Array(1000), DAMM_PROGRAM);
    expectError((await damm(w)).sent, "ReaderBadLayout");
    // The SOL side before the mode: no wrapped SOL AND mode 1.
    setFixture(w.client, "damm-sol-usdc", {
      mutate: (data) => (data.fill(7, 168, 232), (data[AT.collectFeeMode] = 1)),
    });
    expectError((await damm(w)).sent, "PoolHasNoSolSide");
    // The mode before the target: a pool that cannot move AND a target of zero.
    setFixture(w.client, "damm-sol-usdc", { mutate: (data) => (data[AT.collectFeeMode] = 1) });
    expectError((await damm(w, { target: 0n })).sent, "AnswerImpossibleAtBirth");
    // The target's reach before row 3: a counter near the top, a target in row 3's gap past `u64::MAX`.
    const high = TOP - 1_000n;
    setFixture(w.client, "damm-sol-usdc", {
      mutate: (data) => new DataView(data.buffer).setBigUint64(AT.dammProtocolA, high, true),
    });
    expectError((await damm(w, { target: TOP + 1n })).sent, "AnswerImpossibleAtBirth");
  });
});
