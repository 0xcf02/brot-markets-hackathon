/**
 * Purpose: stage 1 and the hourly scan never stop the keeper (Sprint 47's fix round; coordinator H1, red team H2, H3
 *          and L7, diff audit L1) [ORCH 2026-11-24, decisions 21 and 22], on a fake RPC: a kind 0 contest listed after
 *          a kind 19 one whose proofs throw is still re-read, and the failing one backs off; a kind 19 contest without
 *          its proofs re-reads with none (stage 2) and alerts once; the scan runs only with kind 19 in view, or once
 *          after a start with bit 19 on; it releases at most three unheld Cakes, oldest first, and a Cake the SDK's
 *          builder refuses (not at its owner's address) stops no other (Sprint 48); it reclaims nothing in an hour
 *          when a Cake does not decode; a failed scan backs off.
 * Version: 0.1.1 (Sprint 48: the Cakes at their owners' addresses, a refused build)
 * Sprint:  47 (lane qs); 48
 */
import { describe, expect, test } from "bun:test";
import { cakeAddress, ContestStage, PROGRAM_ID, PYTH_RECEIVER_ID, Status, type Cake } from "@brot/sdk/read";

import { createCakeMemory, SCAN_EVERY_MS } from "../src/cake-memory";
import { releaseCakes } from "../src/cake-release";
import { cakeScan, RELEASE_PER_SCAN, scanWanted } from "../src/cake-scan";
import type { ChainView } from "../src/chain";
import { contestTask } from "../src/contest";
import { at, KEY } from "./kit/accounts";
import { fakeLanding, row } from "./kit/fake-landing";

const chain = { slot: 10_000n, epoch: 5n, unixTimestamp: 1_000n, epochStartTimestamp: 0n, leaderScheduleEpoch: 5n };
const contested = (n: number, kind: number) =>
  at(n, { kind, status: Status.Contested, contestStage: ContestStage.Stage1, contestEndsAt: 99_999n });
const viewOf = (campaigns: ReturnType<typeof at>[], config: unknown = null) =>
  ({ chain, campaigns, config, metrics: new Map(), vaults: new Map() }) as unknown as ChainView;

describe("stage 1 never stops on a kind 19 contest", () => {
  test("a kind 0 contest after a throwing kind 19 one is re-read; the kind 19 one backs off; no proofs: stage 2, told once", async () => {
    const fake = fakeLanding();
    const landing = await fake.landing();
    const alerts: string[] = [];
    const events: string[] = [];
    let asked = 0;
    let throws = true;
    const deps = {
      rpcB: landing.rpc,
      alerter: { alert: (kind: string, key: string) => alerts.push(`${kind}:${key}`) > 0 },
      waits: new Map<string, bigint>(),
      failures: new Map<string, { tries: number; until: bigint }>(),
      log: (event: string) => void events.push(event),
      cakeProofs: async () => {
        asked++;
        if (throws) throw new Error("Pyth's service hangs");
        return null;
      },
    };
    const view = viewOf([contested(1, 19), contested(2, 0)]);
    await contestTask(deps as never, landing, view, false);
    // Kind 19 goes last: the kind 0 contest is re-read (simulated, not sent: KEEPER_SETTLE off) before it throws.
    expect([asked, fake.simulated.length, events]).toEqual([1, 1, ["reread-not-sent", "reread-error"]]);
    deps.waits.clear(); // the kind 0 contest's ten-minute wait after a page it did not send (Sprint 56) over: contest-not-sent-wait.test.ts
    await contestTask(deps as never, landing, view, false);
    expect([asked, fake.simulated.length]).toEqual([1, 2]); // backed off; the kind 0 contest re-read again
    throws = false;
    deps.failures.clear(); // its back-off over
    await contestTask(deps as never, landing, viewOf([contested(1, 19)]), false);
    expect(alerts).toContain(`contest_reread_differs:${KEY(1)}:proofs`);
    expect(fake.simulated.length).toBe(3); // re-read with no proofs: the program sends it to stage 2
  });
});

/** A Cake at its owner's address (`["cake", owner]`), as the program creates every one. */
const cakeAt = async (n: number, createdSlot: bigint) => ({
  address: await cakeAddress(KEY(20 + n)),
  cake: { ownerTag: 2, owner: KEY(20 + n), payer: KEY(30), createdAt: 1n, createdSlot } as unknown as Cake,
});

describe("the hourly scan", () => {
  test("runs only with kind 19 in view, or once after a start with bit 19 on", () => {
    const bit19 = { switches: { kindsEnabled: 2 ** 19 } };
    expect(scanWanted(viewOf([]), false)).toBe(false);
    expect(scanWanted(viewOf([], bit19), false)).toBe(true);
    expect(scanWanted(viewOf([], bit19), true)).toBe(false);
    expect(scanWanted(viewOf([at(1, { kind: 19 })]), true)).toBe(true);
  });

  test("releases at most three unheld Cakes a scan, oldest first; one the SDK refuses stops no other", async () => {
    const fake = fakeLanding();
    const cakes = await Promise.all([50n, 10n, 40n, 20n, 30n].map((slot, i) => cakeAt(i, slot)));
    const out = await releaseCakes(await fake.landing(), cakes, [], 1_000n, RELEASE_PER_SCAN);
    expect(out.released).toEqual([cakes[1]!.address, cakes[3]!.address, cakes[4]!.address]);
    expect(fake.sent.length).toBe(3);
    const stray = { ...cakes[1]!, address: KEY(9) };
    const next = await releaseCakes(await fake.landing(), [stray, cakes[3]!], [], 1_000n, RELEASE_PER_SCAN);
    expect([next.refused.map((r) => r.cake), next.released]).toEqual([[KEY(9)], [cakes[3]!.address]]);
  });

  test("a Cake that does not decode holds the reclaim; a failed scan backs off", async () => {
    const posted = new Uint8Array(134);
    posted[40] = 1;
    const programs = new Map<string, ReturnType<typeof row>[] | Error>([
      [PROGRAM_ID, [row(KEY(9), new Uint8Array(2_048), PROGRAM_ID)]],
      [PYTH_RECEIVER_ID, [row(KEY(8), posted, PYTH_RECEIVER_ID)]],
    ]);
    const fake = fakeLanding([], undefined, programs);
    const memory = createCakeMemory();
    const events: Record<string, unknown>[] = [];
    const log = (event: string, fields: Record<string, unknown>) => void events.push({ event, ...fields });
    const view = viewOf([at(1, { kind: 19 })]);
    const report = await cakeScan(memory, await fake.landing(), view, 0, log);
    expect(report).toMatchObject({ cakes: 0, posted: 1, reclaimed: 0 });
    expect(events).toContainEqual({ event: "price-reclaim-held", undecodable: 1 });
    expect(fake.sent.length).toBe(0);
    programs.set(PROGRAM_ID, new Error("429"));
    expect(await cakeScan(memory, await fake.landing(), view, SCAN_EVERY_MS, log)).toBeNull();
    expect([memory.mayScan(2 * SCAN_EVERY_MS), memory.mayScan(3 * SCAN_EVERY_MS)]).toEqual([false, true]);
  });
});
