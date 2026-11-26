/**
 * Purpose: F9's Clock crossing is recorded in the first slot at or past N, as Sprint 46's timing duties are tested
 *          (QUESTION-FORMATS-SPEC 1.0.5 sections 3.4 and 6.9; Sprint 51, lane qs), on the same simulated cluster
 *          (tests/kit/clock-sim.ts) whose pace the keeper measures 0.8x to 1.25x off, through the real landing path with a
 *          fake program that answers `ClockNotCrossed` (6335) until the cluster's slot reaches N: the record of `what` 4 with
 *          no account lands within a handful of slots of N, once; an epoch's start is recorded inside the epoch; a moment
 *          beyond the horizon, a crossing already recorded and an idle devnet with no such pot read nothing; a refusal for
 *          good (`RecordAlreadyMade`, 6347) is not retried; a window that lapsed with its target reached is alerted once and
 *          never armed. The bytes are the Codama client's `cake_record` of `what` 4 (one subject, `at` zero, no account).
 * Version: 0.1.0
 * Sprint:  51 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { address } from "@solana/kit";
import { CakeState, Format, PROGRAM_ID, SubjectSource, potCakeAddress, type Cake } from "@brot/sdk/read";

import { getCakeRecordInstruction } from "../../../packages/sdk/src/idl/generated/instructions";
import { cakeCrossingIx, potResolutionIxs } from "../src/cake-ix";
import { cakeDecidable } from "../src/cake-rules";
import { createCrossings } from "../src/crossing-duty";
import { SLOTS_PER_EPOCH } from "../src/clock-rules";
import { ACTUAL_MS, cluster, deadlineIn, S0, slotAt, T0 } from "./kit/clock-sim";
import { fakeLanding } from "./kit/fake-landing";

const POT = address("8hVuTo69CRiKdbbMDTKhymnXXAVi6zqCikLz4EuDZbjo");

/** A pot's Cake on the Clock: slot `n` (field 0) or epoch `n` (field 1), deadline `d`. */
const when = (o: { field: 0 | 1; n: bigint; d: bigint; done?: boolean }): Cake =>
  ({
    state: CakeState.Open,
    format: Format.When,
    subjectCount: 1,
    subjects: [
      { source: SubjectSource.Clock, field: o.field, group: 0, direction: 0, account: POT, feedId: new Uint8Array(32) },
    ],
    content: {
      opensAt: BigInt(T0 / 1_000),
      deadlineAt: o.d,
      threshold: o.field === 0 ? o.n : 0n,
      epochStart: o.field === 1 ? o.n : 0n,
      epochEnd: 0n,
    },
    infoAt: o.done ? 5n : 0n,
    counterGraceSecs: 300,
    recorded: o.done ? 2 : 0, // the crossing is the subject's measure record
  }) as unknown as Cake;

async function harness(measured: number) {
  const c = cluster();
  const fake = fakeLanding();
  const landing = await fake.landing();
  const rpc = landing.rpc as unknown as Record<string, (...a: unknown[]) => unknown>;
  const [simulate, send] = [rpc.simulateTransaction!, rpc.sendTransaction!];
  const refusal: { code: bigint | null } = { code: null };
  let target = { slot: 0n, epoch: null as bigint | null };
  const reached = () => (target.epoch === null ? c.chain().slot >= target.slot : c.chain().epoch >= target.epoch);
  const sentAt: { slot: bigint; epoch: bigint; unix: bigint; resolve: boolean }[] = [];
  const cakeAt = await potCakeAddress(POT);
  const resolveData = Buffer.from((await potResolutionIxs(cakeAt, POT))[0]!.data!);
  /** The wire holds `cake_resolve`'s bytes: the program refuses a record before N, never a resolution. */
  const isResolve = (wire: unknown) => Buffer.from(String(wire), "base64").includes(resolveData);
  rpc.simulateTransaction = (wire) => {
    const code = refusal.code ?? (reached() || isResolve(wire) ? null : 6335n);
    return code === null
      ? simulate(wire)
      : {
          send: async () => ({
            context: { slot: 1n },
            value: {
              err: { InstructionError: [0n, { Custom: code }] },
              logs: [],
              unitsConsumed: 5_000n,
              innerInstructions: [],
            },
          }),
        };
  };
  rpc.sendTransaction = (wire) => {
    const now = c.chain();
    sentAt.push({ slot: now.slot, epoch: now.epoch, unix: now.unixTimestamp, resolve: isResolve(wire) });
    return send(wire);
  };
  let reads = 0;
  const [alerts, logs] = [[] as string[], [] as string[]];
  const crossings = createCrossings({
    ...{ readClock: async () => (reads++, c.chain()), pace: async () => measured, now: c.now, setTimer: c.setTimer },
    ...{
      alerter: { alert: (kind: string, key: string) => (alerts.push(`${kind}:${key}`), true) },
      log: (e: string) => void logs.push(e),
    },
  });
  const view = (cake: Cake | null) =>
    ({ chain: c.chain(), pots: cake === null ? [] : [{ address: POT, pot: {}, cakeAt, cake }] }) as never;
  return {
    c,
    fake,
    landing,
    crossings,
    view,
    sentAt,
    reads: () => reads,
    alerts,
    refusal,
    aim: (t: typeof target) => (target = t),
    cakeAt,
  };
}

describe("F9's slot crossing", () => {
  for (const k of [0.8, 0.95, 1.05, 1.25])
    test(`recorded in the first slot at or past N, the pace measured at ${k}x`, async () => {
      const h = await harness(ACTUAL_MS * k);
      const D = deadlineIn(300);
      const N = slotAt(D, -120);
      h.aim({ slot: N, epoch: null });
      expect(await h.crossings.plan(h.view(when({ field: 0, n: N, d: D })), h.landing, h.c.now())).toBe(1);
      await h.c.runUntil(T0 + 240_000);
      expect(h.sentAt.length).toBe(1);
      const slot = h.sentAt[0]!.slot;
      expect(slot >= N).toBe(true);
      expect(Number(slot - N) * ACTUAL_MS).toBeLessThanOrEqual(1_500); // a few slots, never the cycle's minute
      expect(h.reads()).toBeLessThanOrEqual(16);
    });

  test("the bytes are the Codama client's cake_record of what 4: one subject, `at` zero, no account after the slots", async () => {
    const h = await harness(ACTUAL_MS);
    const mine = await cakeCrossingIx(h.cakeAt, POT, 0);
    const codama = getCakeRecordInstruction(
      { cake: h.cakeAt, owner: POT, what: 4, subjects: 1, at: 0n },
      { programAddress: PROGRAM_ID },
    );
    expect(Array.from(mine.data ?? [])).toEqual(Array.from(codama.data ?? []));
    expect(mine.accounts?.map((a) => a.address)).toEqual((codama.accounts ?? []).map((a) => a.address));
  });

  test("a crossing beyond the horizon, an idle devnet and one already recorded read nothing and arm nothing", async () => {
    const h = await harness(ACTUAL_MS);
    const far = when({ field: 0, n: S0 + 1_000_000n, d: deadlineIn(86_400) });
    expect(await h.crossings.plan(h.view(far), h.landing, h.c.now())).toBe(0);
    expect(await h.crossings.plan(h.view(null), h.landing, h.c.now())).toBe(0);
    const done = when({ field: 0, n: S0 - 1n, d: deadlineIn(86_400), done: true });
    expect(await h.crossings.plan(h.view(done), h.landing, h.c.now())).toBe(0);
    await h.c.runUntil(T0 + 3_600_000);
    expect([h.reads(), h.sentAt.length, h.alerts]).toEqual([0, 0, []]);
  });

  test("a refusal for good is not retried: the program says it is recorded already", async () => {
    const h = await harness(ACTUAL_MS);
    h.refusal.code = 6347n; // RecordAlreadyMade
    const D = deadlineIn(600);
    const N = S0 - 1n; // already crossed: due at once
    expect(await h.crossings.plan(h.view(when({ field: 0, n: N, d: D })), h.landing, h.c.now())).toBe(1);
    await h.c.runUntil(T0 + 60_000);
    expect(h.sentAt.length).toBe(0);
    expect(h.reads()).toBe(2); // the duty's read and the record's own (it tells the deadline's resolution from the record): no retry
  });

  test("a window that lapsed with its target reached and no record is alerted once and never armed", async () => {
    const h = await harness(ACTUAL_MS);
    const lapsed = when({ field: 0, n: S0 - 1n, d: BigInt(T0 / 1_000) - 1_000n }); // deadline + 300 s long past
    for (let i = 0; i < 3; i++) expect(await h.crossings.plan(h.view(lapsed), h.landing, h.c.now())).toBe(0);
    expect(h.alerts).toEqual([`crossing_missed:${POT}`]);
    // Its target never reached by the deadline's grace is the honest "not by the deadline": no alert.
    const never = await harness(ACTUAL_MS);
    expect(
      await never.crossings.plan(
        never.view(when({ field: 0, n: S0 + 10n ** 9n, d: BigInt(T0 / 1_000) - 1_000n })),
        never.landing,
        never.c.now(),
      ),
    ).toBe(0);
    expect(never.alerts).toEqual([]);
  });
});

describe("a target the cluster has not reached by the deadline is resolved in the deadline's own second", () => {
  // Lane qp's reviews (L1, L4): once the cluster passes N after the deadline "not by the deadline" can no longer resolve alone
  // (reached and unrecorded is a missed window), so the duty acts AT the deadline, not at the run's minute.
  for (const k of [0.8, 1, 1.25])
    for (const after of [60, 2])
      // N is 60 s, or 2 s, past the deadline
      test(`the pace measured at ${k}x, N ${after} s after the deadline: one resolution, in the first second of the deadline, no record`, async () => {
        const h = await harness(ACTUAL_MS * k);
        const D = deadlineIn(90);
        const N = slotAt(D, after);
        h.aim({ slot: N, epoch: null });
        expect(await h.crossings.plan(h.view(when({ field: 0, n: N, d: D })), h.landing, h.c.now())).toBe(1);
        await h.c.runUntil(T0 + 240_000);
        expect(h.sentAt.map((s) => s.resolve)).toEqual([true]);
        const sent = h.sentAt[0]!;
        expect(sent.unix >= D && sent.unix <= D + 1n).toBe(true); // the deadline's second, never the run's minute
        expect(sent.slot < N).toBe(true); // before the cluster passed N: "not by the deadline" could still be said
        expect(h.alerts).toEqual([]);
      });

  test("an epoch not started by the deadline is resolved at it too", async () => {
    const h = await harness(ACTUAL_MS);
    const D = deadlineIn(90);
    const E = S0 / SLOTS_PER_EPOCH + 5n; // days away
    h.aim({ slot: 0n, epoch: E });
    expect(await h.crossings.plan(h.view(when({ field: 1, n: E, d: D })), h.landing, h.c.now())).toBe(1);
    await h.c.runUntil(T0 + 240_000);
    expect(h.sentAt.map((s) => s.resolve)).toEqual([true]);
  });

  test("the worst delay of the cycle: a pot the plan first sees after N waits for the next run, a minute at most", async () => {
    // The default cycle is 60 s (KEEPER_CYCLE_MS): a keeper restarted just after N plans at its first run, and the duty (a
    // target already reached is due at once) records in that run's own second; the wait is the cycle's, never longer.
    const h = await harness(ACTUAL_MS);
    const N = S0 + 10n;
    h.aim({ slot: N, epoch: null });
    await h.c.runUntil(T0 + 60_000); // the cluster passed N a minute ago and nothing planned it
    expect(await h.crossings.plan(h.view(when({ field: 0, n: N, d: deadlineIn(3_600) })), h.landing, h.c.now())).toBe(
      1,
    );
    await h.c.runUntil(T0 + 62_000);
    expect(h.sentAt.map((s) => s.resolve)).toEqual([false]); // the crossing, in the second the plan ran
    expect(h.sentAt[0]!.unix - BigInt(T0 / 1_000)).toBeLessThanOrEqual(61n);
  });
});

describe("when the Cake is decidable (`pot_when.rs`'s verdict)", () => {
  const D = 2_000_000n;
  const slotQ = (done = false) => when({ field: 0, n: 1_000n, d: D, done });
  const epochQ = when({ field: 1, n: 7n, d: D });
  test("a recorded crossing decides at once; a target not reached is 'not by the deadline' at the deadline", () => {
    expect(cakeDecidable(slotQ(true), 5n, 0n, true, 10n)).toBe(true);
    expect(cakeDecidable(slotQ(), D - 1n, 0n, true, 999n)).toBe(false);
    expect(cakeDecidable(slotQ(), D, 0n, true, 999n)).toBe(true);
    expect(cakeDecidable(epochQ, D - 1n, 6n, true, 0n)).toBe(false);
    expect(cakeDecidable(epochQ, D, 6n, true, 0n)).toBe(true);
  });

  test("a target reached and never recorded is a missed window once its record's window is over, not before", () => {
    expect(cakeDecidable(slotQ(), D + 300n, 0n, true, 1_000n)).toBe(false); // the Clock's grace is not over
    expect(cakeDecidable(slotQ(), D + 301n, 0n, true, 1_000n)).toBe(true);
    expect(cakeDecidable(epochQ, D - 5n, 7n, true, 0n)).toBe(false); // inside epoch 7
    expect(cakeDecidable(epochQ, D - 5n, 8n, true, 0n)).toBe(true); // epoch 7 is over, unrecorded
    expect(cakeDecidable(slotQ(), D + 301n, 0n, true, null)).toBe(true); // without the slot: only the grace's end is certain
    expect(cakeDecidable(slotQ(), D, 0n, true, null)).toBe(false);
  });
});

describe("F9's epoch start", () => {
  test("recorded in epoch E, within seconds of its first slot, the cluster crossing into it near the plan", async () => {
    const h = await harness(ACTUAL_MS);
    const E = S0 / SLOTS_PER_EPOCH + 1n;
    h.aim({ slot: 0n, epoch: E });
    const toStart = Number(E * SLOTS_PER_EPOCH - S0) * ACTUAL_MS;
    await h.c.runUntil(T0 + toStart - 120_000);
    const D = BigInt(Math.floor((T0 + toStart) / 1_000)) + 400_000n;
    expect(await h.crossings.plan(h.view(when({ field: 1, n: E, d: D })), h.landing, h.c.now())).toBe(1);
    await h.c.runUntil(T0 + toStart + 60_000);
    expect(h.sentAt.map((s) => s.epoch)).toEqual([E]);
  });
});
