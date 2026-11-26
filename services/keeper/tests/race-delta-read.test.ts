/**
 * Purpose: a 404 of the service is a verdict per feed, never the whole minute's (Sprint 51 delta round, lane qs; red team D4),
 *          turned from the reviewer's proof: a race on two feeds of which one has no update at all (a closed market) answers 404
 *          to every joint request, and the readable feed's touch is still found and recorded, while the minute stays a hole for
 *          the feed that has none; a joint answer that holds a hit but lacks the other feed, whose own request is 404, keeps
 *          the hit; a single-feed race asks once. The fix's absence fails each test at its named assertion.
 * Version: 0.1.0
 * Sprint:  51 (lane qs: the delta round)
 */
import { describe, expect, test } from "bun:test";

import { HermesRefused } from "../src/pyth-hermes";
import { touchTasks } from "../src/race-duty";
import { scanOf } from "../src/race-state";
import { feedId, hex, OPEN, race, taskOf } from "./kit/race-fixture";

const M = 60n;
const numberOf = (feed: string) => Number(`0x${feed.slice(0, 2)}`);

/** A service where feed 1 climbs to its target (8,000) at minute 4 and feed 2 has no update; `joint` says what the joint request does. */
function service(joint: "404" | "feed 1 only") {
  const asked: { minute: bigint; feeds: number[] }[] = [];
  const client = {
    async updateAt(feeds: readonly string[], minute: bigint) {
      const numbers = feeds.map(numberOf);
      asked.push({ minute, feeds: numbers });
      if (numbers.includes(2) && (numbers.length === 1 || joint === "404")) throw new HermesRefused(404, false);
      const parsed = { feedId: feedId(1), price: minute >= OPEN + 4n * M ? 8_100n : 1n, conf: 1n, exponent: -8 };
      const update = {
        message: new Uint8Array(),
        proof: [],
        parsed: { ...parsed, publishTime: minute + 1n, prevPublishTime: minute - 1n },
      };
      return { vaa: new Uint8Array(), updates: [update] };
    },
  };
  return { client, asked };
}

describe("a 404 is a verdict per feed", () => {
  test("a joint 404 (one feed has no update): the other feed is asked alone, its touch recorded, the minutes are holes for the first", async () => {
    const { client, asked } = service("404");
    const t = await taskOf(race(), OPEN + 60n * M, client as never);
    await touchTasks(t.task);
    expect(asked.some((a) => a.feeds.length === 1 && a.feeds[0] === 1)).toBe(true); // feed 1 was asked alone
    expect(t.posted).toEqual([{ at: OPEN + 4n * M, feeds: [hex(1)] }]); // its touch at minute 4 is proved
    expect(t.fake.sent.length).toBe(1); // and recorded
    expect(scanOf(t.memory.race, t.cakeAt).holes).toEqual([{ from: OPEN, to: OPEN + 4n * M }]); // unread for feed 2 alone
  });

  test("a joint answer with the hit but without the other feed, whose own request is 404: the hit is kept", async () => {
    const { client } = service("feed 1 only");
    const t = await taskOf(race(), OPEN + 60n * M, client as never);
    await touchTasks(t.task);
    expect(t.posted).toEqual([{ at: OPEN + 4n * M, feeds: [hex(1)] }]);
    expect(t.fake.sent.length).toBe(1);
    expect(scanOf(t.memory.race, t.cakeAt).holes).toEqual([{ from: OPEN, to: OPEN + 4n * M }]);
  });

  test("a race on one feed asks once for a minute: its 404 is the verdict of the joint request too", async () => {
    const asked: bigint[] = [];
    const client = {
      async updateAt(_: readonly string[], minute: bigint) {
        asked.push(minute);
        throw new HermesRefused(404, false);
      },
    };
    const t = await taskOf(race({ targets: [8_000n] }), OPEN + 60n * M, client as never);
    await touchTasks(t.task);
    expect(asked.length).toBe(new Set(asked.map(String)).size); // never twice for one minute
    expect(scanOf(t.memory.race, t.cakeAt).holes).toEqual([{ from: OPEN, to: OPEN + 50n * M }]); // old enough to be gone
  });
});
