/**
 * Purpose: kind 13's `open_time` row at an opening, on both sides (lane qp-b's fix round of Sprint 54, interface row appended after `ccd3b396`): a CLMM pool whose
 *          `PoolState.open_time` (a u64 Unix second at 1,080) is LATER than the campaign's deadline is `AnswerImpossibleAtBirth`, for RAYDIUM'S PROGRAM ONLY (PancakeSwap's
 *          and Stabble's captures hold zero there, which places no offset, so the field is not read under their programs); equal to the deadline is not late; a time past an
 *          i64 is past any deadline. The order is the program's: the SOL side and the swap bit come first, the target's own rows after. `validateOpenCampaign` against
 *          `user_open_campaign` on the same LiteSVM world. Needs the SBF build with lane qp-b's fix round. Filter: `bun test tests/ -t "kind 13's open_time"`.
 * Version: 0.1.0
 * Sprint:  54 (lane qw, fix round, item 9)
 */
import { describe, test } from "bun:test";
import { address } from "@solana/kit";

import type { BrotErrorName } from "../brot/errors";
import * as P from "../brot/program";
import { poolsWorld, REAL, type PoolsWorld } from "../brot/questions-pools-kit";
import { setFixture } from "../brot/readers";
import { now } from "../brot/setup";
import { both } from "./pools-open-both";

const K = P.ReaderKind;
const RAYDIUM_DEVNET = address("devi51mZmdwUJGU9hjN27vEz64Gps7uUefqxg27EAtH");
const PANCAKE = address("HpNfyc2Saw7RKkQd8nEL4khUcuPhQ7WwY1B2qjx8jxFq");
const STABBLE = address("6dMXqGZ3ga2dikrYS9ovDXgHGh5RUsb2RTUj6hrQXhk6");
const OPEN_TIME_AT = 1_080;
const BASE = REAL.clmmFees0 + 300n * P.SOL;

/** The pool as captured, re-owned, with `change` applied; then one paid opening on both sides. */
async function open(
  w: PoolsWorld,
  expected: BrotErrorName | "accepted",
  owner: ReturnType<typeof address>,
  change: (data: Uint8Array, view: DataView) => void,
  more: { target?: bigint; deadlineAt?: bigint } = {},
) {
  setFixture(w.client, "pool-clmm-sol-usdc", { owner, mutate: change });
  const deadlineAt = more.deadlineAt ?? now(w.client) + 7n * P.DAY;
  await both(w, expected, { kind: K.ClmmFeesAtLeast, target: more.target ?? BASE, deadlineAt });
}

describe("kind 13's open_time at an opening", () => {
  test("Raydium: a pool that opens after the deadline is NO from the start; at the deadline it opens; past an i64 it is late", async () => {
    const w = await poolsWorld();
    const deadlineAt = now(w.client) + 7n * P.DAY;
    const at = (t: bigint) => (_: Uint8Array, view: DataView) => view.setBigUint64(OPEN_TIME_AT, t, true);
    await open(w, "AnswerImpossibleAtBirth", RAYDIUM_DEVNET, at(deadlineAt + 1n), { deadlineAt });
    await open(w, "AnswerImpossibleAtBirth", RAYDIUM_DEVNET, at((1n << 63n) + 5n), { deadlineAt });
    await open(w, "AnswerImpossibleAtBirth", RAYDIUM_DEVNET, at((1n << 64n) - 1n), { deadlineAt });
    await open(w, "accepted", RAYDIUM_DEVNET, at(deadlineAt), { deadlineAt, target: BASE + 1n });
  });

  test("Raydium: the captured open_time (2024) opens, and the row comes before the target's own rows but after the swap bit", async () => {
    const w = await poolsWorld();
    const deadlineAt = now(w.client) + 7n * P.DAY;
    const late = (_: Uint8Array, view: DataView) => view.setBigUint64(OPEN_TIME_AT, deadlineAt + 100n, true);
    // The target met would be TargetAlreadyTouched; the late pool is refused first.
    await open(w, "AnswerImpossibleAtBirth", RAYDIUM_DEVNET, late, { deadlineAt, target: 0n });
    // No wrapped-SOL side comes first, then the swap bit (both give the program's own name), then the time.
    await open(
      w,
      "PoolHasNoSolSide",
      RAYDIUM_DEVNET,
      (data, view) => (data.fill(7, 73, 137), view.setBigUint64(OPEN_TIME_AT, deadlineAt + 100n, true)),
      { deadlineAt },
    );
    await open(w, "TargetAlreadyTouched", RAYDIUM_DEVNET, () => {}, { deadlineAt, target: 0n });
    await open(w, "accepted", RAYDIUM_DEVNET, () => {}, { deadlineAt, target: BASE + 2n });
  });

  test("PancakeSwap and Stabble: open_time is not read, so a later time still opens", async () => {
    const w = await poolsWorld();
    const deadlineAt = now(w.client) + 7n * P.DAY;
    const late = (_: Uint8Array, view: DataView) => view.setBigUint64(OPEN_TIME_AT, deadlineAt + 1_000n, true);
    for (const [i, owner] of [PANCAKE, STABBLE].entries())
      await open(w, "accepted", owner, late, { deadlineAt, target: BASE + 10n + BigInt(i) });
  });
});
