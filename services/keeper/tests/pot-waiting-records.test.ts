/**
 * Purpose: an open pot whose every DUE record cannot be tried is waiting, not hot (Sprint 53's fix round, decision D27; red team H1, coordinator H1), on
 *          fakes: the records' own back-off keys (`price:`, `stamprec:`, `clockrec:`, `poolrec:`) end the hot state, the pot waits for the EARLIEST retry
 *          of its due records, a record with no back-off (a try due), of a kind whose key is not known, or in the seconds before it can be tried, is
 *          work and not waiting, and a record that can never be tried (no Pyth service key, KEEPER_CAKE=off, a feed the devnet build does not record) waits
 *          for the end of its window. The walked days (day-walk.test.ts, (d)) prove the counts on the binary.
 * Version: 0.1.0
 * Sprint:  53 (lane qs: the fix round)
 */
import { describe, expect, test } from "bun:test";
import { CakeState, Format, Status, SubjectSource, type ChainTime } from "@brot/sdk/read";

import { createCakeMemory } from "../src/cake-memory";
import { feedHex } from "../src/cake-rules";
import type { PotAt } from "../src/pot-chain";
import { potTurn } from "../src/pot-pace";
import { potWaiting } from "../src/pot-waiting";

const DEADLINE = 1_800_000_000n + 20n * 86_400n;
const GRACE = 86_400n;
const chainAt = (t: bigint) => ({ unixTimestamp: t, slot: 9n, epoch: 1n }) as unknown as ChainTime;
const feed = (n: number) => new Uint8Array(32).fill(n);
const pot = (subjects: { source: SubjectSource; feed?: number }[], format = Format.Guess): PotAt =>
  ({
    address: "P",
    cakeAt: "C",
    pot: { status: Status.Open, voidReason: 0, finalAt: 0n, entriesCloseAt: 0n, reviewEndsAt: 0n, reviewWindowSecs: 0 },
    cake: {
      state: CakeState.Open,
      format,
      subjectCount: subjects.length,
      subjects: subjects.map((s) => ({ source: s.source, field: 0, group: 0, direction: 0, account: "11111111111111111111111111111111", feedId: feed(s.feed ?? 1) })),
      recorded: 0,
      records: [],
      content: { opensAt: DEADLINE - 100n, deadlineAt: DEADLINE, epochStart: 0n, epochEnd: 0n, targets: [], bounds: [], threshold: 0n },
      infoAt: 0n,
      bookClosesAt: 0n,
      priceGraceSecs: Number(GRACE),
      counterGraceSecs: 300,
      reserved: new Uint8Array(107),
    },
  }) as unknown as PotAt;
const PRICES = [{ source: SubjectSource.PythPrice }, { source: SubjectSource.PythPrice, feed: 2 }];
const due = chainAt(DEADLINE + 30n);
const at = (waiting: ReturnType<typeof potWaiting>, p: PotAt, t = due) => [waiting(p, t), potTurn(p, t, waiting)] as const;

describe("a due record in its own back-off is no reason to be hot", () => {
  const price = {} as never;
  test("both price records in back-off: the pot waits for the earlier retry; one with no back-off is a try due, so it is not waiting", () => {
    const memory = createCakeMemory();
    const waiting = potWaiting({ memory, price }, () => 1_000_000);
    const p = pot(PRICES);
    expect(at(waiting, p)[0]).toBeNull(); // nothing tried yet: work
    expect(potTurn(p, due, waiting).hot).toBe(true);
    memory.failed("price:C:0:1", 1_000_000); // one minute
    expect(at(waiting, p)[0]).toBeNull(); // subject 1's record has no back-off: a try is due
    for (let i = 0; i < 3; i++) memory.failed("price:C:1:1", 1_000_000); // 1, 2 and 4 minutes: the third try ends at 4 minutes
    const [until, turn] = at(waiting, p);
    expect(until).toBe(due.unixTimestamp + 60n); // the earlier retry, subject 0's, a minute on
    expect(turn).toMatchObject({ hot: false, work: false, turn: due.unixTimestamp + 60n });
    expect(potWaiting({ memory, price }, () => 1_061_000)(p, due)).toBeNull(); // the minute is over: a try is due again
  });

  test("a curve's stamp in back-off waits; its try at the end is one a minute doubling to 30, never 15 s", () => {
    const memory = createCakeMemory();
    const waiting = potWaiting({ memory, price: null } as never, () => 0);
    const p = pot([{ source: SubjectSource.DbcGraduation }]);
    expect(waiting(p, due)).toBeNull(); // the stamp is due and was never tried
    for (let i = 0; i < 6; i++) memory.failed("stamprec:C:0", 0); // 1, 2, 4, 8, 16, 30 minutes: now at 30
    expect(waiting(p, due)).toBe(due.unixTimestamp + 1_800n);
    expect(potTurn(p, due, waiting)).toMatchObject({ hot: false, turn: due.unixTimestamp + 1_800n });
  });

  test("a race's liveness record waits on its own key (`price:<cake>:<subject>:5`), a keyless one on its window", () => {
    const memory = createCakeMemory();
    const waiting = potWaiting({ memory, price }, () => 0);
    const race = pot([{ source: SubjectSource.PythPrice }], Format.Race);
    (race.cake as { bookClosesAt: bigint }).bookClosesAt = DEADLINE + 3_600n;
    expect(waiting(race, due)).toBeNull();
    memory.failed("price:C:0:5", 0);
    expect(waiting(race, due)).toBe(due.unixTimestamp + 60n);
  });
});

describe("a record that can never be tried waits for its window's end", () => {
  const p = pot([{ source: SubjectSource.PythPrice, feed: 7 }]);
  const end = DEADLINE + GRACE + 1n;
  test("no Pyth service key, the duties off, a feed the devnet build does not record", () => {
    const memory = createCakeMemory();
    expect(potWaiting({ memory, price: null }, () => 0)(p, due)).toBe(end);
    expect(potWaiting({ memory, price: {} as never, backstopOnly: true }, () => 0)(p, due)).toBe(end);
    const recordable = new Set([feedHex(feed(1))]);
    expect(potWaiting({ memory, price: {} as never, recordable }, () => 0)(p, due)).toBe(end); // feed 7 is not on the list
    expect(potWaiting({ memory, price: {} as never, recordable: new Set([feedHex(feed(7))]) }, () => 0)(p, due)).toBeNull(); // a recordable feed is work
  });
});
