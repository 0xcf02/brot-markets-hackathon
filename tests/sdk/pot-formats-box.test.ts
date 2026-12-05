/**
 * Purpose: the creation box's four formats against the binary (QUESTION-FORMATS-SPEC 1.0.6 sections 6.8 to 6.11; Sprint 52, the
 *          shapes Sprint 51 carried): the box's own `askOfDraft` names a "which gets there first" question on prices (targets
 *          typed in US dollars, stored at each feed's exponent) and on percent changes, a "when" question on a slot and on an
 *          epoch's start (dates typed, read at 00:00 UTC), a "how many" question and an order of three, and `validatePotOpen` and
 *          the program accept each from the same LiteSVM world; and a draft the program would refuse stays refused in both.
 *          Needs the SBF build. Filter: `bun test tests/ -t "the creation box's four formats"`.
 * Version: 0.1.0
 * Sprint:  52 (lane qw)
 */
import { describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";
import { Format } from "@brot/sdk/read";

import { FIRST_DRAFT, type PotDraft, type PotWorld } from "../../app/features/pot-open/question";
import { askOfDraft } from "../../app/features/pot-open/question-formats";
import { clockAt, E0, S0 } from "../brot/questions-clock-kit";
import { installLive } from "../brot/questions-new-kit";
import { potWorld } from "../brot/questions-pot-kit";
import { setMainnetEpochSchedule } from "../brot/readers";
import { now } from "../brot/setup";
import { both } from "./pot-open-both";

const FORMATS =
  (1 << Format.MultipleChoice) |
  (1 << Format.Race) |
  (1 << Format.When) |
  (1 << Format.HowMany) |
  (1 << Format.Ranking);
const [BTC, ETH, SOL] = ["Crypto.BTC/USD", "Crypto.ETH/USD", "Crypto.SOL/USD"];
const DAY = 86_400n;
const day = (t: bigint) => new Date(Number(t) * 1000).toISOString().slice(0, 10);
const draft = (over: Partial<PotDraft> = {}, f: Partial<PotDraft["f"]> = {}): PotDraft => ({
  ...FIRST_DRAFT,
  ...over,
  f: { ...FIRST_DRAFT.f, ...f },
});
const worldOf = (w: Awaited<ReturnType<typeof potWorld>>, over: Partial<PotWorld> = {}): PotWorld => {
  const c = w.client.svm.getClock();
  return {
    chain: { unixTimestamp: c.unixTimestamp, slot: c.slot, epoch: c.epoch },
    exponent: null,
    pace: null,
    exponents: { [BTC]: -8, [SOL]: -8 },
    ...over,
  };
};
const asked = (d: PotDraft, world: PotWorld): R.PotAsk => {
  const q = askOfDraft(d, world);
  if (!("ask" in q)) throw new Error(`a gap: ${q.gap}`);
  return q.ask;
};

describe("the creation box's four formats", () => {
  test("prices picked in any order are named in the program's canonical order (ascending feed id), targets with them", async () => {
    // The default draft picks SOL, ETH, BTC: the program refuses a subject list that is not ascending by feed id.
    const w = await potWorld({ formats: FORMATS });
    expect(await both(w, asked(draft(), worldOf(w)))).toEqual({ sdk: "accepted", program: "accepted" });
    const w2 = await potWorld({ formats: FORMATS });
    await installLive(w2, ["BTC", "SOL"]);
    const rows = [
      { ticker: SOL, up: true, target: "140" },
      { ticker: BTC, up: false, target: "60000" },
    ];
    const race = asked(draft({ shape: "race" }, { race: rows }), worldOf(w2));
    // BTC's id is the lower: it comes first, and its target and way with it.
    expect([race.values, race.subjects.map((s) => s.direction)]).toEqual([
      [60_000n * 10n ** 8n, 140n * 10n ** 8n],
      [1, 0],
    ]);
    expect(await both(w2, race)).toEqual({ sdk: "accepted", program: "accepted" });
    const w3 = await potWorld({ formats: FORMATS });
    for (const shape of ["count", "rank"] as const) {
      const ask = asked(draft({ shape, tickers: [SOL, ETH, BTC] }, { edges: "1, 2" }), worldOf(w3));
      expect(await both(w3, ask)).toEqual({ sdk: "accepted", program: "accepted" });
    }
  });

  test("which gets there first: targets in US dollars at each feed's exponent, and in percent; both open", async () => {
    const w = await potWorld({ formats: FORMATS });
    await installLive(w, ["BTC", "SOL"]);
    const rows = (...r: [string, boolean, string][]) => r.map(([ticker, up, target]) => ({ ticker, up, target }));
    const price = asked(
      draft({ shape: "race" }, { race: rows([BTC, true, "100000"], [SOL, true, "140"]) }),
      worldOf(w),
    );
    expect([price.format, price.answerCount, price.values]).toEqual([
      Format.Race,
      3,
      [100_000n * 10n ** 8n, 140n * 10n ** 8n],
    ]);
    expect(await both(w, price)).toEqual({ sdk: "accepted", program: "accepted" });
    const w2 = await potWorld({ formats: FORMATS });
    const percent = asked(
      draft({ shape: "race" }, { raceMode: "percent", race: rows([BTC, true, "10"], [SOL, false, "15.5"]) }),
      worldOf(w2),
    );
    expect([percent.values, percent.subjects.map((s) => [s.field, s.direction])]).toEqual([
      [1_000n, 1_550n],
      [
        [1, 0],
        [1, 1],
      ],
    ]);
    expect(await both(w2, percent)).toEqual({ sdk: "accepted", program: "accepted" });
  });

  test("when: a slot of the network and the start of an epoch, from dates typed", async () => {
    const make = async () => {
      const w = await potWorld({ formats: FORMATS, sources: 1 << 4 });
      setMainnetEpochSchedule(w.client);
      const t = now(w.client);
      clockAt(w, { slot: S0, epoch: E0, unix: t, start: t - 40_000n });
      return { w, t };
    };
    const { w, t } = await make();
    const periods = `${day(t + 2n * DAY)}, ${day(t + 3n * DAY)}`;
    const until = day(t + 4n * DAY);
    const slot = asked(
      draft({ shape: "when" }, { periods, until, whenKind: "slot", whenValue: String(S0 + 500_000n) }),
      worldOf(w),
    );
    expect([slot.answerCount, slot.epochStart, slot.values![7]]).toEqual([4, 0n, S0 + 500_000n]);
    expect(await both(w, slot)).toEqual({ sdk: "accepted", program: "accepted" });
    const next = await make();
    const epoch = asked(
      draft({ shape: "when" }, { periods, until, whenKind: "epoch", whenValue: String(E0 + 1n) }),
      worldOf(next.w),
    );
    expect([epoch.epochStart, epoch.values![7], epoch.subjects[0]!.field]).toEqual([E0 + 1n, 0n, 1]);
    expect(await both(next.w, epoch)).toEqual({ sdk: "accepted", program: "accepted" });
  });

  test("how many and in what order: the ranges, the direction and the smallest change; the order of three", async () => {
    const w = await potWorld({ formats: FORMATS });
    const count = asked(
      draft({ shape: "count", tickers: [BTC, SOL, ETH] }, { edges: "1, 2", higher: false, minChange: "5" }),
      worldOf(w),
    );
    expect([count.answerCount, count.orderDesc, count.values]).toEqual([3, true, [1n, 2n, 0n, 0n, 0n, 0n, 0n, 500n]]);
    expect(await both(w, count)).toEqual({ sdk: "accepted", program: "accepted" });
    const w2 = await potWorld({ formats: FORMATS });
    const rank = asked(draft({ shape: "rank", tickers: [BTC, SOL, ETH] }), worldOf(w2));
    expect([rank.answerCount, rank.subjects.length]).toEqual([6, 3]);
    expect(await both(w2, rank)).toEqual({ sdk: "accepted", program: "accepted" });
  });
});
