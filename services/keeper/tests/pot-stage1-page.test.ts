/**
 * Purpose: the page of a pot's stage-1 re-read, on fakes (Sprint 55, lane qs; src/pot-reread-page.ts and src/pot-contest.ts, held to
 *          `pot_reread.rs` and `reread_race.rs`): the records a page names, in the program's order, from the Pot's cursor and at most 14 a page;
 *          a race's measure at its touch's own minute; a Cake of any other source has no price to prove; a race's late touch is offered as the
 *          search proof only on the page that completes the records, and a search the simulation refuses is dropped and told once, the page
 *          sent without it; a task's failure backs the pot off and never stops another pot's page.
 * Version: 0.1.0
 * Sprint:  55 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { address, getAddressEncoder } from "@solana/kit";
import { ContestStage, Format, Status, SubjectSource } from "@brot/sdk/read";

import { createCakeMemory } from "../src/cake-memory";
import { proofKey } from "../src/cake-price";
import { bit } from "../src/cake-rules";
import { potContestTask } from "../src/pot-contest";
import { PAGE_PROOFS, planPage, priceOnly, recordNeeds } from "../src/pot-reread-page";
import { newScan } from "../src/race-state";
import { KEY } from "./kit/accounts";
import { cake as cakeOf } from "./kit/cake-fixture";
import { fakeLanding } from "./kit/fake-landing";

const feedOf = (n: number) => new Uint8Array(32).fill(n);
const hex = (n: number) => Buffer.from(feedOf(n)).toString("hex");
const OPENS = 1_000_000n;
const DEADLINE = 2_000_000n;

/** A price Cake of `n` subjects with every record made (`recorded`) and each touch's minute `100 + i` after the opening. */
function priced(n: number, format = Format.OverUnder, recorded?: number) {
  const base = cakeOf({ sources: Array(n).fill(SubjectSource.PythPrice), format });
  const all = Array.from({ length: 2 * n }, (_, i) => 2 ** i).reduce((a, b) => a + b, 0);
  return {
    ...base,
    recorded: recorded ?? all,
    subjects: base.subjects.map((s, i) => ({ ...s, feedId: feedOf(i + 1) })),
    records: Array.from({ length: n }, (_, i) => ({ eventAt: OPENS + BigInt(100 * (i + 1)) })),
  } as never as ReturnType<typeof cakeOf>;
}
const potAt = (cake: unknown, cursor = 0, n = 1) =>
  ({
    address: KEY(n),
    cakeAt: KEY(20 + n),
    cake,
    pot: { status: Status.Contested, contestState: ContestStage.Stage1, contestStageEndsAt: 5_000_000n, contestStage2Secs: 172_800, stageOneCursor: cursor, finalAt: 0n },
  }) as never;

describe("the records of a page", () => {
  test("every recorded record, subject by subject, a baseline before its measure: baselines at the opening, measures at the deadline", () => {
    const needs = recordNeeds(priced(3));
    expect(needs.map((n) => [n.feed, n.at])).toEqual(
      [1, 2, 3].flatMap((i) => [[hex(i), OPENS], [hex(i), DEADLINE]]),
    );
  });

  test("a record not made is no record: a level price (no baseline) and a missing measure are skipped", () => {
    const c = priced(2, Format.OverUnder, bit(0, 1) | bit(1, 0)); // subject 0's measure and subject 1's baseline
    expect(recordNeeds(c).map((n) => [n.feed, n.at])).toEqual([[hex(1), DEADLINE], [hex(2), OPENS]]);
  });

  test("a race's measure is its touch's own minute, its baseline the opening", () => {
    const needs = recordNeeds(priced(2, Format.Race));
    expect(needs.map((n) => n.at)).toEqual([OPENS, OPENS + 100n, OPENS, OPENS + 200n]);
  });

  test("only a Cake whose every subject is a Pyth price can be re-proven", () => {
    expect(priceOnly(priced(2))).toBe(true);
    for (const source of [SubjectSource.DammV2Fees, SubjectSource.StakePoolYield, SubjectSource.Clock, SubjectSource.DbcGraduation])
      expect(priceOnly(cakeOf({ sources: [source, source] }))).toBe(false);
  });
});

describe("the page the cursor is at", () => {
  const plan = (c: unknown, cursor: number, mem = createCakeMemory()) => {
    const asked: number[] = [];
    const rpc = { getProgramAccounts: () => ({ send: async () => [] }), getSignaturesForAddress: () => ({ send: async () => [] }) } as never;
    return { asked, mem, run: () => planPage({ deps: null, rpc, writer: KEY(1), memory: mem, mayPost: false }, potAt(c, cursor)) };
  };

  test("a Cake of counters has a page with no proof and is not proofless; a price Cake whose proofs are not found is proofless", async () => {
    expect(await plan(cakeOf({ sources: [SubjectSource.DammV2Fees, SubjectSource.DammV2Fees] }), 0).run()).toEqual({ proofs: [], proofless: false, searched: false, last: true });
    expect(await plan(priced(2), 0).run()).toMatchObject({ proofs: [], proofless: true, last: true });
  });

  test("a page names at most 14 records, and only the last page is `last`", async () => {
    expect(PAGE_PROOFS).toBe(14);
    const ten = priced(10); // 20 records
    expect(await plan(ten, 0).run()).toMatchObject({ last: false });
    expect(await plan(ten, 6).run()).toMatchObject({ last: true }); // 14 left
    expect(await plan(ten, 7).run()).toMatchObject({ last: true });
    expect(recordNeeds(ten).slice(6)).toHaveLength(14);
  });

  test("a pot with no record at all is complete by an empty page", async () => {
    expect(await plan(priced(2, Format.OverUnder, 0), 0).run()).toEqual({ proofs: [], proofless: false, searched: false, last: true });
  });
});

describe("a race's late touch is the search proof of the last page", () => {
  const [feed, minute] = [hex(1), OPENS + 100n];
  const SEARCH = KEY(12);
  const none = { getProgramAccounts: () => ({ send: async () => [] }), getSignaturesForAddress: () => ({ send: async () => [] }) } as never;
  const racing = (recorded: number) => priced(1, Format.Race, recorded);

  test("offered after the page's own proofs only on the last page, only for a race, only when the keeper holds its proof account", async () => {
    const mem = createCakeMemory();
    mem.race.set(String(KEY(21)), { ...newScan(), late: { subject: 0, minute } });
    const page = (cake: unknown, cursor = 0) => planPage({ deps: null, rpc: none, writer: KEY(1), memory: mem, mayPost: false }, potAt(cake, cursor, 1));
    // No record at all: the page has nothing to prove and is the last; the search proof is not held yet.
    expect((await page(racing(0))).searched).toBe(false);
    mem.proofs.set(proofKey(feed, minute), SEARCH);
    expect(await page(racing(0))).toMatchObject({ proofs: [SEARCH], searched: true, last: true });
    // Not a race: never searched. Not the last page: not yet.
    expect((await page(priced(1, Format.OverUnder, 0))).searched).toBe(false);
    expect((await page(priced(10, Format.Race, 2 ** 20 - 1))).searched).toBe(false); // 20 records, 14 a page
  });
});

describe("a pot's task", () => {
  const stand = async (refuse: Uint8Array[]) => {
    const fake = fakeLanding(refuse, undefined, undefined, 6349n);
    const landing = await fake.landing();
    const alerts: string[] = [];
    const logs: string[] = [];
    const deps = {
      rpcB: landing.rpc,
      alerter: { alert: (kind: string, key: string) => alerts.push(`${kind}:${key}`) > 0 },
      waits: new Map<string, bigint>(),
      failures: new Map<string, { tries: number; until: bigint }>(),
      log: (e: string) => void logs.push(e),
      potPage: async () => ({ proofs: [KEY(9), KEY(10)], proofless: false, searched: true, last: true }),
    };
    return { fake, landing, deps, alerts, logs };
  };
  const view = (pots: unknown[]) => ({ chain: { slot: 10n, epoch: 1n, unixTimestamp: 1_000n }, pots }) as never;
  const report = () => ({ simulated: 0, waiting: 0, differs: 0, sent: 0, refused: 0 });

  test("a refused search is dropped: the page is simulated again without it, told once, and sent without it", async () => {
    const search = Uint8Array.from(getAddressEncoder().encode(KEY(10)));
    const s = await stand([search]);
    const r = report();
    await potContestTask(s.deps as never, s.landing, view([potAt(priced(1))]), true, r, s.deps.log);
    expect(r).toMatchObject({ simulated: 2, sent: 1 });
    expect(s.alerts[0]).toBe(`contest_reread_differs:${KEY(1)}:search`); // told once, with the program's own refusal
    expect([s.fake.simulated.length, s.fake.count(s.fake.simulated, search), s.fake.count(s.fake.sent, search)]).toEqual([3, 1, 0]); // the task's two simulations and the landing's own before it sends
  });

  test("a throwing page backs the pot off for 60 s and never stops the next pot's page", async () => {
    const s = await stand([]);
    let n = 0;
    s.deps.potPage = async () => {
      if (n++ === 0) throw new Error("the keeper's RPC hangs");
      return { proofs: [], proofless: false, searched: false, last: true };
    };
    const r = report();
    await potContestTask(s.deps as never, s.landing, view([potAt(priced(1), 0, 1), potAt(priced(1), 0, 2)]), false, r, s.deps.log);
    expect(r).toMatchObject({ refused: 1, simulated: 1 });
    expect(s.logs).toEqual(["pot-reread-error", "pot-reread-not-sent"]);
    expect(s.deps.failures.get(KEY(1))).toMatchObject({ tries: 1, until: 1_060n });
    const again = report();
    await potContestTask(s.deps as never, s.landing, view([potAt(priced(1), 0, 1)]), false, again, s.deps.log);
    expect(again).toMatchObject({ waiting: 1, simulated: 0 }); // backed off
  });

  test("a pot not at stage 1, a final one and one whose Cake is gone are not touched", async () => {
    const s = await stand([]);
    const base = potAt(priced(1)) as never as { pot: Record<string, unknown>; cake: unknown };
    const others = [
      { ...base, pot: { ...base.pot, contestState: ContestStage.Stage2 } },
      { ...base, pot: { ...base.pot, status: Status.InReview } },
      { ...base, cake: null },
    ];
    const r = report();
    await potContestTask(s.deps as never, s.landing, view(others), true, r, s.deps.log);
    expect(r).toEqual(report());
    expect(s.fake.simulated).toHaveLength(0);
  });
});
