/**
 * Purpose: the epoch kinds' question key on the binary (the audit's F-2, approved by Ronaldo, 2026-10-25; spec 1.0.2
 *          section 5.9): a stake-pool campaign is answered by its epoch, so its key leaves the deadline out and the
 *          same pool, target and epoch is one question at any deadline (`DuplicateQuestion` at D + 300 and D + 600);
 *          another epoch or another target is a new one; a price campaign still asks a new question one grid step
 *          later. The key's bytes are pinned in programs/brot-markets/tests/open_v5_rules.rs and
 *          tests/sdk/question-key.test.ts.
 * Version: 0.0.1
 * Sprint:  24 (the review round)
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";

import { tryHouseOpen } from "./free-openings";
import type * as I from "./instructions";
import { openingWorld, otherKind, tryOpen, type OpeningWorld } from "./opening";
import * as P from "./program";
import { questionKeyOf } from "./question";
import { fixtureBytes, setClock, setFixture, setMainnetEpochSchedule, STAKE_POOL_OFFSETS } from "./readers";
import { expectError, expectOk, now } from "./setup";

const POOL = P.ReaderKind.StakePoolTvlAtLeast;
const u64At = (at: number) => new DataView(fixtureBytes("stakepool-jitosol").buffer).getBigUint64(at, true);
/** JitoSOL's pool: the epoch of its last update, and a target 5% above the higher of its two totals. */
const EPOCH = u64At(STAKE_POOL_OFFSETS.lastUpdateEpoch);
const HIGH = [u64At(STAKE_POOL_OFFSETS.totalLamports), u64At(STAKE_POOL_OFFSETS.lastEpochTotalLamports)].reduce(
  (a, b) => (a > b ? a : b),
);
const TARGET = (HIGH * 105n) / 100n;

/** A world on the mainnet schedule, its clock 1,000 slots into JitoSOL's last updated epoch, and the pool. */
async function poolWorld() {
  const w = await openingWorld();
  setMainnetEpochSchedule(w.client);
  setClock(w.client, { epoch: EPOCH, slot: EPOCH * 432_000n + 1_000n });
  return { w, pool: setFixture(w.client, "stakepool-jitosol").address };
}

/** A team key's free stake-pool opening (a house opening, Sprint 25) of `pool` with `over` on the canonical arguments. */
const open = async (w: OpeningWorld, pool: Address, over: Partial<I.OpenArgs>) =>
  (await tryHouseOpen(w, w.team, otherKind(POOL, TARGET, { epoch: EPOCH + 1n, ...over }), { slots: { metric: pool } }))
    .sent;

describe("the epoch kinds' question leaves the deadline out", () => {
  test("the same pool, target and epoch is one question at D, D + 300 and D + 600", async () => {
    const { w, pool } = await poolWorld();
    const d = now(w.client) + 7n * P.DAY;
    expectOk(await open(w, pool, { deadlineAt: d }));
    for (const later of [300n, 600n]) expectError(await open(w, pool, { deadlineAt: d + later }), "DuplicateQuestion");
    // The kit's key agrees: no deadline in it.
    const q = { kind: POOL, direction: P.Direction.Above, metric: pool, target: TARGET, epoch: EPOCH + 1n };
    expect(questionKeyOf({ ...q, deadlineAt: d })).toEqual(questionKeyOf({ ...q, deadlineAt: d + 600n }));
  });

  test("another epoch, or another target, is a new question", async () => {
    const { w, pool } = await poolWorld();
    const d = now(w.client) + 7n * P.DAY;
    expectOk(await open(w, pool, { deadlineAt: d }));
    expectOk(await open(w, pool, { deadlineAt: d, epoch: EPOCH + 2n }));
    expectOk(await open(w, pool, { deadlineAt: d, target: TARGET + 1n }));
  });

  test("a price campaign still asks a new question one grid step later", async () => {
    const w = await openingWorld();
    const d = now(w.client) + 7n * P.DAY;
    const first = await tryOpen(w, w.creator, { deadlineAt: d - (d % 300n) });
    expectOk(first.sent);
    const target = first.args.target;
    expectError(
      (await tryOpen(w, w.creator, { target, deadlineAt: first.args.deadlineAt + 299n })).sent,
      "DuplicateQuestion",
    );
    expectOk((await tryOpen(w, w.creator, { target, deadlineAt: first.args.deadlineAt + 300n })).sent);
  });
});
