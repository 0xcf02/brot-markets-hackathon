/**
 * Purpose: the cadence of the R3 deadline Clock record inside its 300 s window (Sprint 56's fix round, red team M2): the first try at
 *          `deadline + 5 s` (the price records' margin) and not before; then a fixed 10 s between tries, whatever fails, not the Cake duties'
 *          1-minute doubling (three tries in the window); the alert on time left (120 s or less, no record), never on the first failure;
 *          `RecordAlreadyMade` is done; the due R3 Cakes go first in the Cake loop. On a fake RPC that refuses the record's bytes.
 * Version: 0.1.0
 * Sprint:  56 (lane qc, the fix round)
 */
import { describe, expect, test } from "bun:test";
import { cakeAddress, SubjectSource } from "@brot/sdk/read";
import { buildLedgerClockRecord } from "@brot/sdk/tx";

import { SETTLE_SECS } from "../src/cake-duty";
import { LEDGER_RETRY_MS, LEDGER_SETTLE_SECS, ledgerFirst, ledgerMissing } from "../src/cake-ledger";
import { ledgerClockTasks } from "../src/cake-ledger-duty";
import { createCakeMemory } from "../src/cake-memory";
import { KEY } from "./kit/accounts";
import { cake as cakeOf, D } from "./kit/cake-fixture";
import { fakeLanding } from "./kit/fake-landing";

const OWNER = KEY(21);
const ledger = (made = false) =>
  ({
    ...cakeOf({ sources: [SubjectSource.Ledger] }),
    records: [{ measureSlot: made ? 7n : 0n }],
  }) as never as ReturnType<typeof cakeOf>;

async function setup(refuse: boolean, code = 1n) {
  const ix = await buildLedgerClockRecord({ owner: OWNER, subjectCount: 1 });
  const fake = fakeLanding(refuse ? [new Uint8Array(ix.data!)] : [], undefined, undefined, code);
  const memory = createCakeMemory();
  const [alerts, logs] = [[] as string[], [] as string[]];
  const cakeAt = await cakeAddress(OWNER);
  const cake = ledger();
  /** One run at chain time `now` and machine time `ms`. */
  const run = async (now: bigint, ms: number) => {
    const missing = ledgerMissing(cake, now);
    const task = {
      ...{
        deps: { memory, log: (e: string) => void logs.push(e) },
        landing: await fake.landing(),
        campaign: OWNER,
        cakeAt,
        cake,
        missing,
      },
      ...{ nowMs: ms, view: { chain: { unixTimestamp: now } }, report: { failed: 0 } },
      alert: (kind: string, key: string) => void alerts.push(`${kind}:${key}`),
    };
    return { recorded: await ledgerClockTasks(task as never), failed: task.report.failed };
  };
  return { fake, run, alerts, logs, cakeAt };
}

describe("the first try waits the price records' margin", () => {
  test("the margin is the price records' SETTLE_SECS; nothing before deadline + 5 s, a try at it", async () => {
    expect(LEDGER_SETTLE_SECS).toBe(SETTLE_SECS);
    const s = await setup(false);
    await s.run(D - 1n, 1_000);
    await s.run(D + 4n, 2_000);
    expect(s.fake.simulated.length).toBe(0);
    expect((await s.run(D + 5n, 3_000)).recorded).toBe(1);
    expect([s.fake.simulated.length, s.fake.sent.length]).toEqual([1, 1]);
  });
});

describe("a refused try is tried again every 10 s inside the window", () => {
  test("whatever fails, the next try is 10 s later (not 60, 120), never earlier, and the alert is on time left", async () => {
    const s = await setup(true);
    expect(LEDGER_RETRY_MS).toBe(10_000);
    const ms = 1_000_000;
    expect((await s.run(D + 5n, ms)).failed).toBe(1);
    expect(s.alerts).toEqual([]); // 295 s left: a first failure is no alarm
    await s.run(D + 14n, ms + 9_000);
    expect(s.fake.simulated.length).toBe(1); // 9 s later: not yet
    await s.run(D + 15n, ms + 10_000);
    await s.run(D + 25n, ms + 20_000);
    await s.run(D + 35n, ms + 30_000);
    expect(s.fake.simulated.length).toBe(4); // every 10 s: far more than the three tries 60 s doubling fits in 300 s
    expect(s.alerts).toEqual([]);
    await s.run(D + 180n, ms + 175_000); // 119 s left, no record: alerted, on this try
    expect(s.alerts).toEqual([`cake_grace_ending:${s.cakeAt}:ledgerclock:ending`]);
    await s.run(D + 181n, ms + 176_000); // gated: still alerted (the alerter de-duplicates by key), no new try
    expect(s.fake.simulated.length).toBe(5);
    expect(s.logs.every((l) => l === "cake-ledger-clock")).toBe(true);
  });

  test("a lagging node's RecordOutOfWindow inside the window is a try like any other: tried again in 10 s, not backed off a minute", async () => {
    const s = await setup(true, 6346n); // RecordOutOfWindow answers the record's simulation
    await s.run(D + 5n, 1_000_000);
    expect(s.fake.simulated.length).toBe(1);
    await s.run(D + 15n, 1_010_000);
    expect(s.fake.simulated.length).toBe(2); // still inside the window: tried again, not backed off a minute
  });
});

describe("the due R3 Cakes go first", () => {
  test("an R3 Cake whose record is due leads the loop; the others keep their order", () => {
    const [plain, due, madeAlready, early] = [
      { cake: cakeOf(), n: "plain" },
      { cake: ledger(), n: "due" },
      { cake: ledger(true), n: "made" },
      { cake: ledger(), n: "early" },
    ];
    expect(ledgerFirst([plain, madeAlready, due], D + 1n).map((c) => c.n)).toEqual(["due", "plain", "made"]);
    expect(ledgerFirst([plain, early], D - 1n).map((c) => c.n)).toEqual(["plain", "early"]); // before the deadline nothing is due
  });
});
