/**
 * Purpose: the campaign's oven and stages (services/vitrine/src/shape.ts and campaigns.ts) on synthetic rows: today's
 *          cap from the campaign's ramp, lowered by its own cap for the day and by the master one (the smaller wins);
 *          no next batch while the campaign is not running, even with the master switch on; and the stages per touch
 *          as numbers, a missing step as zero. Split from campaigns.test.ts to keep both short.
 * Version: 0.1.0 (2026-11-07)
 * Sprint:  Vitrine by campaign (2026-11-07)
 */
import { describe, expect, test } from "bun:test";

import { stagesOf } from "../../services/vitrine/src/campaigns";
import { capOf, ovenOf } from "../../services/vitrine/src/shape";

describe("the campaign's oven and stages", () => {
  const today = "2026-11-07";
  const ramp = { start: today, step: 100, max_touch1: 3000, max_total: 3000, cap_date: today, cap_today: 800 };

  test("today's cap takes the campaign's own cap and the master one, the smaller winning", () => {
    expect(capOf({}, ramp, today)).toBe(800);
    expect(capOf({ cap_date: today, cap_today: 300 }, ramp, today)).toBe(300);
    expect(capOf({}, { ...ramp, cap_date: "2026-11-06" }, today)).toBe(3000);
    const oven = ovenOf({ sending: {}, ramp, today }, new Date());
    expect(oven).toMatchObject({ campaignCap: 800, masterCap: null, capSetToday: true, capToday: 800 });
  });

  test("no next batch while the campaign is not running, even with the master switch on", () => {
    const row = { sending: { paused: false }, today, last_batch_at: "2026-11-07T11:50:00Z" };
    const now = new Date("2026-11-07T12:03:00Z");
    expect(ovenOf(row, now, false).nextBatchAt).toBeNull();
    expect(ovenOf(row, now, true).nextBatchAt).toBe("2026-11-07T12:10:00.000Z");
  });

  test("the stages per touch, as numbers, a missing step as zero", () => {
    const [t1] = stagesOf([{ touch: 1, claimed: "10", handed: 10, delivered: 9, bounced: 1, opened: 4 }]);
    expect(t1).toEqual({
      ...{ touch: 1, claimed: 10, handed: 10, delivered: 9, bounced: 1, opened: 4 },
      ...{ clicked: 0, visited: 0, replied: 0, unsubscribed: 0 },
    });
  });
});
