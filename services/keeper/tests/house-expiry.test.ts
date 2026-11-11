/**
 * Purpose: no house period is lost in silence (Sprint 36 lane s36f1's fix round; diff audit L-1, red team L2 and L3):
 *          a period whose opening is still pending when the next period is due is refused and alerted once
 *          (`house_open_failed`, outcome `expired`, its runbook deploy/vps/runbooks/house-open-failed.md); a transient
 *          refusal whose wait would end past its period is refused at once; a wait longer than the longest one (a wall
 *          clock moved back) is over; a failed send stops at `MAX_TRIES`. Filter: `bun test services/keeper`.
 * Version: 0.1.0
 * Sprint:  36 (pre-beta verification), fix lane s36f1
 */
import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { ALERT_KINDS } from "../src/alert";
import { houseCycle } from "../src/house-open";
import { LONGEST_WAIT_MS, MAX_TRIES } from "../src/house-retry";
import { houseDir, NOW, opener, STALE } from "./kit/house-opener";

const dir = houseDir();
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const HOUR = 3_600n;

describe("no house period is lost in silence", () => {
  test("a period still pending when the next is due: refused and alerted once, with its runbook", async () => {
    const o = await opener(join(dir, "a.json"), [{ outcome: "refused", code: STALE }, { outcome: "landed" }]);
    expect(await houseCycle(o.ctx)).toMatchObject({ retrying: 1 });
    o.setChain(NOW + HOUR); // period 2 is due; period 1 still waits for its retry
    o.clock.ms += 30_000;
    expect(await houseCycle(o.ctx)).toMatchObject({ refused: 1, opened: 1 });
    const [first, second] = JSON.parse(readFileSync(join(dir, "a.json"), "utf8")).openings;
    expect([first.period, first.status, second.period, second.status]).toEqual([1, "refused", 2, "landed"]);
    expect(o.alerts).toEqual([
      { kind: "house_open_failed", detail: expect.objectContaining({ period: 1, outcome: "expired", code: STALE }) },
    ]);
    expect(ALERT_KINDS).toContain("house_open_failed");
    expect(existsSync("deploy/vps/runbooks/house-open-failed.md")).toBe(true);
    await houseCycle(o.ctx);
    expect(o.alerts).toHaveLength(1);
  });

  test("a transient refusal whose wait would end past its period is refused at once", async () => {
    const o = await opener(join(dir, "b.json"), [{ outcome: "refused", code: STALE }]);
    o.setChain(NOW + 3_480n); // 20 s before period 1 ends: a 30 s wait would not end inside it
    expect(await houseCycle(o.ctx)).toMatchObject({ refused: 1, retrying: 0 });
    expect(o.record()).toMatchObject({ period: 1, status: "refused" });
  });

  test("a wait longer than the longest one (a wall clock moved back) is over", async () => {
    const path = join(dir, "c.json");
    const o = await opener(path, [{ outcome: "refused", code: STALE }, { outcome: "landed" }]);
    await houseCycle(o.ctx);
    const state = JSON.parse(readFileSync(path, "utf8"));
    state.openings[0].retry_at = o.clock.ms + LONGEST_WAIT_MS + 1;
    writeFileSync(path, JSON.stringify(state));
    expect(await houseCycle(o.ctx)).toMatchObject({ opened: 1 });
  });

  test("a failed send is tried again, at most MAX_TRIES times, then refused", async () => {
    const o = await opener(join(dir, "d.json"), [{ outcome: "failed" }]);
    for (let i = 0; i < MAX_TRIES + 2; i++) await houseCycle(o.ctx);
    expect(o.sent).toHaveLength(MAX_TRIES);
    expect(o.record()).toMatchObject({ status: "refused", tries: MAX_TRIES });
  });
});
