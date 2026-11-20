/**
 * Purpose: the house opener's idle cycle (house-open.ts, the RPC credit cut of 2026-11-18), no cluster: with no item
 *          in the schedule and no opening pending, a cycle reads nothing (an RPC that throws on any use is never
 *          touched) and reports what the reads would have ended in; a pending opening left by an item the team
 *          removed is still read for, refused and alerted once (`expired`), after which the cycles read nothing again.
 * Version: 0.1.0
 * Sprint:  RPC credit cut, 2026-11-18
 */
import { afterAll, describe, expect, test } from "bun:test";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { SolanaRpc } from "@brot/sdk/read";

import { houseCycle, houseIdle } from "../src/house-open";
import { houseDir, opener, STALE } from "./kit/house-opener";

const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
/** A folder of its own per test: each writes its own schedule. */
const fresh = () => (dirs.push(houseDir()), dirs.at(-1)!);
const EMPTY = JSON.stringify({ version: 1, items: [] });
const ZERO = { off: false, due: 0, opened: 0, wouldOpen: 0, refused: 0, failed: 0, retrying: 0, skipped: [] };

/** `rpc` with every method it hands out recorded by name. */
function counted(rpc: SolanaRpc) {
  const used: string[] = [];
  const view = new Proxy(rpc, { get: (target, name) => (used.push(String(name)), Reflect.get(target, name)) });
  return { rpc: view as SolanaRpc, used };
}

describe("an idle house opener reads nothing", () => {
  test("no item and nothing pending: the cycle's report, and not one RPC call", async () => {
    const o = await opener(join(fresh(), "state.json"), [{ outcome: "landed" }]);
    writeFileSync(o.ctx.schedulePath, EMPTY);
    const untouchable = new Proxy({} as SolanaRpc, {
      get: () => {
        throw new Error("the idle cycle used the RPC");
      },
    });
    const report = await houseCycle({ ...o.ctx, landing: { ...o.ctx.landing, rpc: untouchable } });
    expect(report).toEqual(ZERO);
    expect(houseIdle({ version: 1, items: [] }, { version: 1, openings: [] })).toBe(true);
  });

  test("a pending opening whose item left the schedule is still read for and expired once, then nothing", async () => {
    const o = await opener(join(fresh(), "state.json"), [{ outcome: "refused", code: STALE }]);
    expect(await houseCycle(o.ctx)).toMatchObject({ retrying: 1 });
    writeFileSync(o.ctx.schedulePath, EMPTY); // the team removed the item while its period waited for a retry
    const c = counted(o.ctx.landing.rpc);
    const ctx = { ...o.ctx, landing: { ...o.ctx.landing, rpc: c.rpc } };
    expect(await houseCycle(ctx)).toMatchObject({ refused: 1 });
    expect(c.used).toContain("getAccountInfo");
    expect(o.record()).toMatchObject({ status: "refused" });
    expect(o.alerts.map((a) => (a.detail as { outcome: string }).outcome)).toEqual(["expired"]);
    const before = c.used.length;
    expect(await houseCycle(ctx)).toEqual(ZERO);
    expect(c.used.length).toBe(before);
  });
});
