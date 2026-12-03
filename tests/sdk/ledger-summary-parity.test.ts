/**
 * Purpose: a count's `summary.json` taken through `ledgerPostArgsOf` and posted to the binary (QUESTION-FORMATS-SPEC 1.0.8 section 8.3; Sprint 55's fix
 *          round, lane qw): the summary a service writes for each of the four questions, built over the Cake's own range, becomes the post's arguments,
 *          passes `checkLedgerPost`, is sent as `buildLedgerPost`'s bytes, is accepted, and `cake_resolve` then writes what `ledgerCakeVerdict` said.
 *          The cases the reviews asked for: 108 with a negative lead, 107 with the order both ways and a tie (the programs listed in the summary
 *          in the reverse of the Cake's order), 121, and the summary a poster ran with another line (refused before any transaction).
 *          Needs the SBF build. Filter: `bun test tests/ -t "summary.json"`.
 * Version: 0.1.0
 * Sprint:  55 (lane qw, fix round)
 */
import { describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import { cakeResolveIx } from "../brot/questions-cake-flow";
import { readCake } from "../brot/questions-cake-read";
import { addresses } from "../brot/questions-counters-kit";
import { ask, ledgerWorld, openLedger, rangeOf, recordClock } from "../brot/questions-ledger-kit";
import { expectOk, send } from "../brot/setup";
import * as P from "../brot/program";
import { raw } from "./pot-open-both";

type Q = 107 | 108 | 112 | 121;
const SLOT = { 107: 1, 108: 2, 112: 0, 121: 3 } as const;

async function started(question: Q, over: Parameters<typeof ask>[3] = {}) {
  const { w, poster } = await ledgerWorld();
  const a = ask(question, w, await addresses(2), over);
  const o = await openLedger(w, a);
  expectOk(o.sent);
  expectOk(await recordClock(w, a, o.cake, o.campaign));
  return { w, poster, a, o };
}
type Started = Awaited<ReturnType<typeof started>>;

/** What the service writes (`Summary`) for this Cake's range, the rule's slot and the programs' totals in the order they are given. */
function summaryOf(t: Started, q: Q, over: Partial<R.LedgerCountSummary> = {}): R.LedgerCountSummary {
  const r = rangeOf(t.w, t.o.cake);
  const slot = SLOT[q];
  return {
    rule: R.LEDGER_RULE_NAMES[slot]!,
    rule_hash: R.LEDGER_RULE_HASHES[slot]!,
    genesis_hash: R.GENESIS_HASHES.devnet,
    from_slot: Number(r.from_slot),
    to_slot: Number(r.to_slot),
    line: R.ledgerNamesProgram(slot) ? null : String(t.a.line),
    total: "0",
    program_totals: null,
    crossing: null,
    rows_sha256: "22".repeat(32),
    burn_check: { blocks: 3, differing: 0, first_differing_slot: null },
    ...over,
  };
}

/** The whole path of a poster: the summary, the args, the SDK's checks, the builder's bytes, the binary, then the verdict. */
async function post(t: Started, summary: R.LedgerCountSummary, crossingTime: bigint | null = null) {
  const cake = R.viewCake(raw(t.w, t.o.cake)!);
  const args = R.ledgerPostArgsOf(cake, summary, crossingTime, "devnet");
  const clock = t.w.client.svm.getClock();
  R.checkLedgerPost({
    poster: t.poster.address,
    rules: raw(t.w, await P.ledgerRulesPda()),
    cake,
    now: clock.unixTimestamp,
    args,
  });
  expectOk(await send(t.w, [await T.buildLedgerPost({ poster: t.poster, owner: t.o.campaign, args })]));
  const after = R.viewCake(raw(t.w, t.o.cake)!);
  const sdk = R.ledgerCakeVerdict(after, clock.unixTimestamp, clock.epoch);
  expectOk(await send(t.w, [cakeResolveIx(t.o.cake, t.o.campaign)]));
  const c = readCake(t.w, t.o.cake);
  const program = c.state === 1 ? { kind: "Winners", mask: c.winners } : { kind: "Void", reason: c.void_reason };
  expect(sdk).toEqual(program as never);
  return { args, verdict: sdk };
}

const yes = { kind: "Winners", mask: 1 };
const no = { kind: "Winners", mask: 2 };

describe("a count's summary.json through ledgerPostArgsOf, posted to the binary", () => {
  test("112 and 121: a crossing of the Cake's own line is posted and the answer is YES", async () => {
    for (const q of [112, 121] as const) {
      const t = await started(q);
      const r = rangeOf(t.w, t.o.cake);
      const line = t.a.line!;
      const summary = summaryOf(t, q, {
        total: String(line + 7n),
        crossing: { slot: Number(r.to_slot), running: String(line + 7n) },
      });
      const done = await post(t, summary, r.clockTime);
      expect(done.args.totals).toEqual([line + 7n, 0n]);
      expect(done.verdict).toEqual(yes as never);
    }
  });

  test("112: a summary run with another line is refused before any transaction (the red team's --line 1)", async () => {
    const t = await started(112);
    const r = rangeOf(t.w, t.o.cake);
    const line = t.a.line!;
    const other = summaryOf(t, 112, {
      line: "1",
      total: String(line + 5n),
      crossing: { slot: Number(r.from_slot), running: "1" },
    });
    const cake = R.viewCake(raw(t.w, t.o.cake)!);
    expect(() => R.ledgerPostArgsOf(cake, other, r.createdAt, "devnet")).toThrow(/line/);
    // the same crossing under the Cake's own line says what it is: a running total below the line
    expect(() => R.ledgerPostArgsOf(cake, { ...other, line: String(line) }, r.createdAt, "devnet")).toThrow(/below/);
  });

  test("108: a negative lead is posted as it is and the answer is NO; a lead of the gap is YES", async () => {
    for (const [lead, expected] of [
      ["-250", no],
      ["0", no],
      ["1", yes],
    ] as const) {
      const t = await started(108);
      const a = R.viewCake(raw(t.w, t.o.cake)!).subjects[0]!.account;
      const summary = summaryOf(t, 108, { total: "999999", program_totals: [{ program: a, total: lead }] });
      const done = await post(t, summary);
      expect(done.args.totals).toEqual([BigInt(lead), 0n]); // the named program's lead, never the summary's `total`
      expect(done.verdict).toEqual(expected as never);
    }
  });

  test("107: the totals follow the Cake's subject order whatever the summary's, with the order both ways and a tie", async () => {
    const cases: [number, [bigint, bigint], unknown][] = [
      [0, [1_000n, 989n], yes],
      [0, [989n, 1_000n], no],
      [1, [100n, 110n], yes],
      [1, [110n, 100n], no],
      [0, [500n, 500n], no],
      [1, [500n, 500n], no],
    ];
    for (const [orderDesc, totals, expected] of cases) {
      const t = await started(107, { orderDesc });
      const [p0, p1] = R.viewCake(raw(t.w, t.o.cake)!).subjects.map((s) => s.account);
      const summary = summaryOf(t, 107, {
        program_totals: [
          { program: p1!, total: String(totals[1]) },
          { program: p0!, total: String(totals[0]) },
        ],
      });
      const done = await post(t, summary);
      expect(done.args.totals).toEqual(totals);
      expect(done.verdict).toEqual(expected as never);
    }
  });
});
