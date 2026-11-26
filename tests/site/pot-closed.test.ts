/**
 * Purpose: a closed pot's page (Sprint 51; the page Sprint 50 carried, P5): the model told from the read API's own route (its
 *          question, every answer in the question's order, the winners once final, each change only where both records are final
 *          and never for a void, what was paid out), the state words by the settlement ("Paid" only for a finished split,
 *          "Settled" for one answer only and for nobody right, "Void", "Refunded"), the demonstration's sentence, nothing of a
 *          wallet and no way to join; the read that finds it (a route that is not a closed pot is `missing`, one whose format is
 *          off is `hidden`, the wallet is never sent), and the link a closed card carries (`?opening=`). Needs the SBF build
 *          only for the config.
 *          Filter: `bun test tests/ -t "a closed pot's page"`.
 * Version: 0.1.0
 * Sprint:  51 (lane qw)
 */
import { describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";
import { PotAnswerSchema } from "@brot/sdk/schemas";

import { ApiError } from "../../app/lib/api-client";
import { loadClosed } from "../../app/features/pot/closed-load";
import { closedPotModel } from "../../app/features/pot/closed-model";
import { openingOf } from "../../app/features/pot/opening";
import * as P from "../brot/program";
import { potWorld } from "../brot/questions-pot-kit";
import { ADDR, OTHER, summary } from "./pot-list-fixtures";

const NOW = 1_800_700_000n;
const rec = (value: string, final = true) => ({
  value,
  slot: "1",
  time: "1800000000",
  exponent: -8,
  stale: false,
  exponent_changed: false,
  final,
});
const closed = (more: Record<string, unknown> = {}) =>
  PotAnswerSchema.parse({
    ...summary({
      phase: "closed",
      settle_mode: "Split",
      winners: [2],
      closed_at: "1800650000",
      pools: ["1000000000", "0", "2000000000", "0"],
    }),
    as_of_slot: "99",
    chain_time: "1800700000",
    records: [
      { subject: 0, baseline: rec("10000000000"), measure: rec("10100000000") },
      { subject: 1, baseline: rec("20000000000"), measure: rec("19000000000") },
      { subject: 2, baseline: rec("30000000000"), measure: rec("33000000000", false) },
    ],
    snapshot: null,
    settled: {
      entries: 3,
      paid: "2890000000",
      turbo_paid: "0",
      voucher_to_fee: "0",
      one_sided_fees: "0",
      fee_collected: null,
      creator_share: null,
      closed: null,
    },
    ...more,
  });

describe("a closed pot's page", () => {
  test("a finished split is Paid: every answer in order, the winner marked, the changes only where both records are final", () => {
    const page = closedPotModel(closed(), NOW);
    expect(page).toMatchObject({ stateWord: "Paid", stateLine: "The winners are paid.", kind: "Multiple choice" });
    expect(page.question).toBe(
      "Which rises most by 2027-01-20 12:00 UTC: SOL, ETH, BTC or None?".replace(
        /\d{4}.*UTC/,
        R.formatUtc(1800600000n),
      ),
    );
    expect(page.answers.map((a) => [a.name, a.moneyText, a.percent, a.winner])).toEqual([
      ["SOL", "1", 33, false],
      ["ETH", "0", 0, false],
      ["BTC", "2", 66, true],
      ["None", "0", 0, false],
    ]);
    // SOL +1.00%, ETH -5.00%; BTC's measure is not final, so no change; "None" has no record.
    expect(page.answers.map((a) => a.change)).toEqual(["+1.00%", "-5.00%", null, null]);
    expect(page.paidLine).toBe("Paid out: 2.89 SOL");
    expect(page.closedLine).toBe(`This pot closed ${R.formatUtc(1800650000n)}.`);
    expect(page.measuredLine).toBe(
      `From the opening (${R.formatUtc(1800000000n)}) to ${R.formatUtc(1800600000n).slice(0, 10)}`,
    );
    expect(page.standing).toBe("3 SOL was entered, on 2 of 4 answers");
  });

  test("one answer only and nobody right are Settled, never Paid; nobody entered is Refunded", () => {
    const one = closedPotModel(closed({ settle_mode: "OneSided", winners: null }), NOW);
    expect([one.stateWord, one.stateLine]).toEqual([
      "Settled",
      "Every entry was on one answer, so each came back, less the fee.",
    ]);
    const nobody = closedPotModel(closed({ settle_mode: "NobodyRight", winners: [] }), NOW);
    expect(nobody.stateWord).toBe("Settled");
    expect(nobody.stateLine).toContain("Nobody was right.");
    expect(nobody.answers.some((a) => a.winner)).toBe(false);
    const refunded = closedPotModel(closed({ settle_mode: "Refund", winners: null, settled: null }), NOW);
    expect([refunded.stateWord, refunded.stateLine, refunded.paidLine]).toEqual([
      "Refunded",
      "Nobody entered: the opening prize comes back.",
      null,
    ]);
  });

  test("a void shows no winner and no change, and names no cause but a technical failure", () => {
    const cancel = closedPotModel(closed({ cancelled: true, void_reason: "CreatorCancelled" }), NOW);
    expect([cancel.stateWord, cancel.stateLine]).toEqual([
      "Void",
      "The creator cancelled this question before anyone entered.",
    ]);
    expect(cancel.answers.every((a) => !a.winner && a.change === null)).toBe(true);
    expect(cancel.paidLine).toBeNull();
    const failure = closedPotModel(closed({ void_reason: "MissedWindow", winners: [1] }), NOW);
    expect(failure.stateLine).toBe(
      "This question was voided through a technical failure. Every entry comes back, and so does the opening fee.",
    );
    expect(failure.answers.some((a) => a.winner)).toBe(false);
    // A reason the SDK does not know is still a void, said plainly.
    expect(closedPotModel(closed({ void_reason: "SomethingNew" }), NOW).stateLine).toBe(
      "This question was voided. Every entry comes back.",
    );
    expect(JSON.stringify(failure)).not.toMatch(/Brot/);
  });

  test("a tie, a demonstration and the ranges' wording", () => {
    const tied = closedPotModel(closed({ winners: [0, 2] }), NOW);
    expect([tied.tied, tied.answers.filter((a) => a.winner).length]).toEqual([true, 2]);
    expect(closedPotModel(closed({ house_demo: true }), NOW).demo).toBe(R.SITE_WORDS.houseDemo.en);
    expect(closedPotModel(closed({ house_demo: null, origin: "House" }), NOW).demo).toBe(
      "This may be a demonstration.",
    );
    expect(closedPotModel(closed({ house_demo: false }), NOW).demo).toBeNull();
    const ranges = closedPotModel(
      closed({
        names: {
          format: "Ranges",
          answer_count: 3,
          deadline_at: "1800600000",
          subjects: [{ source: "PythPrice", field: 0, key: summary().names.subjects[0]!.key, group: 0 }],
          order_desc: null,
          unit: "price",
          exponent: -8,
          epochs: null,
          answers: [
            { index: 0, kind: "range", subject: null, low: null, high: "6000000000" },
            { index: 1, kind: "range", subject: null, low: "6000000000", high: "7000000000" },
            { index: 2, kind: "range", subject: null, low: "7000000000", high: null },
          ],
        },
        pools: ["1", "2", "3"],
      }),
      NOW,
    );
    expect(ranges.kind).toBe("Ranges");
    expect(ranges.question).toContain("Where does SOL close on");
    expect(ranges.answers.map((a) => a.name)).toEqual(["Below US$60", "US$60 to under US$70", "US$70 or more"]);
    expect(ranges.notes).toContain("A range includes its lower bound and excludes its upper one.");
    expect(ranges.measuredLine).toBeNull();
  });

  test("nothing of a wallet and no way to join: the model has neither", () => {
    const page = closedPotModel(closed(), NOW);
    const text = JSON.stringify(page);
    expect(text).not.toContain(OTHER); // the creator
    expect(text).not.toContain(ADDR);
    expect(Object.keys(page.answers[0]!).sort()).toEqual(["change", "index", "moneyText", "name", "percent", "winner"]);
    expect(Object.keys(page)).not.toContain("mine");
    expect(Object.keys(page)).not.toContain("payLine");
    expect(text).not.toMatch(/Join|each SOL|receives/);
  });

  test("the read: a closed pot of an open format is shown, a hidden one is not, and the wallet is never sent", async () => {
    const config = async (formats: number) => {
      const w = await potWorld({ formats });
      const a = w.client.svm.getAccount(await P.configPda());
      if (!a.exists) throw new Error("no config");
      return R.decodeGlobalConfig({ owner: a.programAddress, data: new Uint8Array(a.data) });
    };
    const f4 = await config(1 << R.Format.MultipleChoice);
    const f5 = await config(1 << R.Format.Ranges);
    const calls: unknown[][] = [];
    const api = (answer: unknown) => ({
      getPot: async (...args: unknown[]) => {
        calls.push(args);
        if (answer instanceof Error) throw answer;
        return PotAnswerSchema.parse(answer);
      },
    });
    const wallet = "SomeWallet1111111111111111111111111111111111";
    const read = (answer: unknown, cfg: R.GlobalConfig, opening?: number) =>
      loadClosed(clockRpc(), cfg, ADDR, wallet, opening, api(answer));
    const shown = await read(closed(), f4, 1);
    expect(shown.kind).toBe("closed");
    expect(shown.kind === "closed" && shown.data.now).toBe(NOW);
    expect(calls[0]).toEqual([ADDR, 1]); // the address and the opening: no wallet in the request
    expect(JSON.stringify(calls)).not.toContain("SomeWallet");
    // An F4 pot is not shown while only F5 is on.
    expect((await read(closed(), f5)).kind).toBe("hidden");
    // Not closed, another address, or no such pot: nothing to show.
    expect((await read({ ...closed(), phase: "settling" }, f4)).kind).toBe("missing");
    expect((await read({ ...closed(), pot: OTHER }, f4)).kind).toBe("missing");
    expect((await read(new ApiError("not_found", 404, "no such pot"), f4)).kind).toBe("missing");
    // Any other failure is the caller's: the page says it could not read, it never says "missing".
    await expect(read(new ApiError("http_error", 500, "down"), f4)).rejects.toThrow();
  });

  test("a link names its opening only as a positive whole number", () => {
    expect([openingOf("3"), openingOf(["4", "5"]), openingOf(undefined)]).toEqual([3, 4, undefined]);
    for (const bad of ["0", "-1", "1.5", "abc", "", "1e3", "1234567890", " 2"]) expect(openingOf(bad)).toBeUndefined();
  });
});

/** A client whose only account is the Clock sysvar, with `NOW` as its Unix time (the 40 bytes `readChainTime` reads). */
function clockRpc(): R.SolanaRpc {
  const data = new Uint8Array(40);
  new DataView(data.buffer).setBigUint64(0, 100n, true);
  new DataView(data.buffer).setBigInt64(32, NOW, true);
  const owner = "Sysvar1111111111111111111111111111111111111";
  const value = { data: [Buffer.from(data).toString("base64"), "base64"], owner };
  return { getAccountInfo: () => ({ send: async () => ({ value }) }) } as unknown as R.SolanaRpc;
}
