/**
 * Purpose: with KEEPER_SETTLE off, the campaigns' stage-1 route does not simulate a re-read every cycle (Sprint 56, lane qc; the pots'
 *          route got it in Sprint 55's fix round, `pot-stage1-keeper.test.ts`): a re-read that simulated fine and was not sent waits
 *          `NOT_SENT_WAIT_SECS` (600 s) of chain time, kind 19's with its proofs' reads too, then is tried once more; nothing is sent;
 *          a kind 19 contest whose proofs cannot be posted says KEEPER_SETTLE is off; with the flag ON nothing waits (a send lands). The 600 s wait on every kind is decided [FD 2026-12-05, "Aceitar as três (Recomendado)"].
 * Version: 0.1.0
 * Sprint:  56 (lane qc)
 */
import { describe, expect, test } from "bun:test";
import { ContestStage, Status } from "@brot/sdk/read";

import type { ChainView } from "../src/chain";
import { contestTask } from "../src/contest";
import { NOT_SENT_WAIT_SECS } from "../src/pot-contest";
import { at } from "./kit/accounts";
import { fakeLanding } from "./kit/fake-landing";

const chainAt = (unixTimestamp: bigint) => ({
  slot: 10_000n,
  epoch: 5n,
  unixTimestamp,
  epochStartTimestamp: 0n,
  leaderScheduleEpoch: 5n,
});
const contested = (n: number, kind: number) =>
  at(n, { kind, status: Status.Contested, contestStage: ContestStage.Stage1, contestEndsAt: 99_999n });
const viewAt = (time: bigint, campaigns: ReturnType<typeof at>[]) =>
  ({ chain: chainAt(time), campaigns, config: null, metrics: new Map(), vaults: new Map() }) as unknown as ChainView;

async function keeper(proofs?: () => Promise<null>) {
  const fake = fakeLanding();
  const landing = await fake.landing();
  const alerts: [string, string, unknown][] = [];
  const events: string[] = [];
  const deps = {
    rpcB: landing.rpc,
    alerter: { alert: (kind: string, key: string, fields: unknown) => alerts.push([kind, key, fields]) > 0 },
    waits: new Map<string, bigint>(),
    failures: new Map<string, { tries: number; until: bigint }>(),
    log: (event: string) => void events.push(event),
    ...(proofs ? { cakeProofs: proofs } : {}),
  };
  return { fake, landing, deps, alerts, events };
}

describe("with KEEPER_SETTLE off a re-read that was not sent waits before its next try", () => {
  test("a kind 0 contest: one simulation, then nothing for ten minutes of chain time, then one more; nothing sent", async () => {
    const k = await keeper();
    const view = (t: bigint) => viewAt(t, [contested(1, 0)]);
    expect(await contestTask(k.deps as never, k.landing, view(1_000n), false)).toMatchObject({ simulated: 1, sent: 0 });
    for (const t of [1_001n, 1_300n, 1_000n + NOT_SENT_WAIT_SECS - 1n]) {
      expect(await contestTask(k.deps as never, k.landing, view(t), false)).toMatchObject({ simulated: 0, waiting: 1 });
    }
    expect(k.fake.simulated.length).toBe(1);
    expect(await contestTask(k.deps as never, k.landing, view(1_000n + NOT_SENT_WAIT_SECS), false)).toMatchObject({
      simulated: 1,
      waiting: 0,
    });
    expect([k.fake.simulated.length, k.fake.sent.length]).toEqual([2, 0]);
    expect(k.events).toEqual(["reread-not-sent", "reread-not-sent"]);
  });

  test("a kind 19 contest: its proofs are asked once per ten minutes, not once per cycle, and the alert says why none is posted", async () => {
    let asked = 0;
    const k = await keeper(async () => (asked++, null));
    const view = (t: bigint) => viewAt(t, [contested(2, 19)]);
    await contestTask(k.deps as never, k.landing, view(5_000n), false);
    for (const t of [5_001n, 5_300n]) await contestTask(k.deps as never, k.landing, view(t), false);
    expect([asked, k.fake.simulated.length, k.fake.sent.length]).toEqual([1, 1, 0]);
    expect(JSON.stringify(k.alerts.find(([, key]) => key.endsWith(":proofs")))).toContain(
      "KEEPER_SETTLE is off so none is posted",
    );
    await contestTask(k.deps as never, k.landing, view(5_000n + NOT_SENT_WAIT_SECS), false);
    expect([asked, k.fake.simulated.length, k.fake.sent.length]).toEqual([2, 2, 0]);
  });

  test("with the flag on nothing waits: the re-read is sent, and a send sets no wait", async () => {
    const k = await keeper();
    const report = await contestTask(k.deps as never, k.landing, viewAt(1_000n, [contested(1, 0)]), true);
    expect([report.sent, k.fake.sent.length, k.deps.waits.size]).toEqual([1, 1, 0]);
  });
});
