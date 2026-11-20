/**
 * Purpose: the evidence table's feed wake (services/indexer/src/feed-wake.ts):
 *          - with nothing watched, or no WebSocket, the feed loop keeps its 15 s poll (with nothing watched, a database
 *            query);
 *          - once every watched account's subscription is live, a change wakes the loop and the timer is the 120 s
 *            safety net;
 *          - one account down puts the loop back on its poll;
 *          - an account no longer watched is unsubscribed.
 *          Fake subscriptions only; no network.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (the one devnet key on Helius's Free plan, 2026-11-18)
 */
import { describe, expect, test } from "bun:test";

import { createFeedWake } from "../../services/indexer/src/feed-wake";

const quiet = () => undefined;
type Note = { account: string; afterMs: number } | null;

/** Per account: a subscription that yields once after `afterMs` (null: refuses), then waits for its abort. */
function fakes(plan: Record<string, Note>) {
  const aborted: string[] = [];
  const subscriberOf = (account: string) => async (signal: AbortSignal) => {
    signal.addEventListener("abort", () => aborted.push(account), { once: true });
    const note = plan[account];
    if (!note) throw new Error("refused");
    return {
      async *[Symbol.asyncIterator]() {
        await Bun.sleep(note.afterMs);
        yield { context: { slot: 1n }, value: null };
        await new Promise<void>((done) => signal.addEventListener("abort", () => done(), { once: true }));
      },
    };
  };
  return { subscriberOf, aborted };
}

describe("the feed wake", () => {
  test("nothing watched, or no WebSocket: the feed loop keeps its poll", async () => {
    const none = createFeedWake({ subscriberOf: null, log: quiet });
    none.watch(["A"]);
    expect(none.live()).toBe(false);
    expect(await none.wait(30)).toBe("timer");
    const empty = createFeedWake({ subscriberOf: fakes({}).subscriberOf, log: quiet });
    empty.watch([]);
    expect(empty.live()).toBe(false);
    expect(await empty.wait(30)).toBe("timer");
  });

  test("every watched account live: a change wakes the loop, the poll gives way to the safety net", async () => {
    const f = fakes({ A: { account: "A", afterMs: 30 }, B: { account: "B", afterMs: 60_000 } });
    const events: string[] = [];
    const wake = createFeedWake({ subscriberOf: f.subscriberOf, log: (e) => events.push(String(e.event)) });
    wake.watch(["A", "B"]);
    await Bun.sleep(5);
    expect(wake.live()).toBe(true);
    expect(events).toEqual(["feed-ws-subscribed", "feed-ws-subscribed"]);
    expect(await wake.wait(40)).toBe("logs"); // A changed; a 40 ms poll would have said "timer"
    wake.watch(["B"]);
    expect(f.aborted).toEqual(["A"]);
    wake.stop();
  });

  test("one watched account down: the feed loop is back on its poll", async () => {
    const f = fakes({ A: { account: "A", afterMs: 60_000 }, B: null });
    const wake = createFeedWake({ subscriberOf: f.subscriberOf, log: quiet, minBackoffMs: 60_000 });
    wake.watch(["A", "B"]);
    await Bun.sleep(5);
    expect(wake.live()).toBe(false);
    expect(await wake.wait(40)).toBe("timer");
    wake.stop();
  });
});
