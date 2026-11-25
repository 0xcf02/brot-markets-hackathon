/**
 * Purpose: the site's client of the read API's pot routes (`createPotApi`, QUESTION-FORMATS-SPEC 1.0.5 section 9; Sprint 50):
 *          the open and closed lists, one pot, a wallet's rows and one shared win, each parsed by the shared schemas, a list
 *          dropping the one odd item, an error answer thrown as the API's own. Needs no binary.
 *          Filter: `bun test tests/ -t "the pot routes' client"`.
 * Version: 0.1.0
 * Sprint:  50 (lane qw)
 */
import { describe, expect, test } from "bun:test";

import { createPotApi } from "../../app/lib/api-pots";

const SOL = "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d";
const ETH = "ff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace";
const BTC = "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43";
const ADDR = "5Rx8o5c5frxqF17mZwvTFg36ZcW5xU12ePojqDbj9n8o";
const OTHER = "6G2dTdHbeKVTyaNMcvgjZvx6c2x4Dq7uAAevsVf1uVNm";

const names = {
  format: "MultipleChoice",
  answer_count: 4,
  deadline_at: "1800600000",
  subjects: [SOL, ETH, BTC].map((key) => ({ source: "PythPrice", field: 0, key, group: 0 })),
  order_desc: false,
  unit: null,
  exponent: -8,
  epochs: null,
  answers: [
    { index: 0, kind: "subject", subject: 0, low: null, high: null },
    { index: 1, kind: "subject", subject: 1, low: null, high: null },
    { index: 2, kind: "subject", subject: 2, low: null, high: null },
    { index: 3, kind: "none", subject: null, low: null, high: null },
  ],
};
const summary = (more: Record<string, unknown> = {}) => ({
  pot: ADDR,
  opening: 1,
  cake: OTHER,
  complete: true,
  house_demo: false,
  origin: "Paid",
  tier: "Loaf",
  currency: "Sol",
  creator: OTHER,
  opens_at: "1800000000",
  entries_close_at: "1800500000",
  deadline_at: "1800600000",
  phase: "open",
  cancelled: false,
  void_reason: null,
  settle_mode: null,
  winners: null,
  wallets: 3,
  prize_lamports: "425000000",
  resolved_at: null,
  closed_at: null,
  closed_slot: null,
  names,
  pools: ["1000000000", "0", "2000000000", "0"],
  ...more,
});
const row = (more: Record<string, unknown> = {}) => ({
  pot: ADDR,
  opening: 1,
  phase: "closed",
  cancelled: false,
  settle_mode: "Split",
  void_reason: null,
  winners: [2],
  house_demo: false,
  currency: "Sol",
  answers: [
    { answer: 2, amount: "2000000000", turbo: "0", joins: 1, paid: "2890000000", turbo_paid: "0", net: "890000000" },
  ],
  put_in: "2000000000",
  received: "2890000000",
  net: "890000000",
  settled: true,
  first_slot: "11",
  last_slot: "12",
  names,
  ...more,
});

describe("the pot routes' client", () => {
  test("each route is read, an odd list item dropped, and the API's own error thrown", async () => {
    const seen: string[] = [];
    const answers: Record<string, unknown> = {
      "/api/v1/pots": { items: [summary(), { pot: 1 }] },
      [`/api/v1/pots/${ADDR}`]: { ...summary(), as_of_slot: "950", chain_time: "1800000950" },
      [`/api/v1/wallets/${OTHER}/pot-entries`]: { items: [row(), { nope: true }] },
    };
    const fake = async (url: string) => {
      const path = new URL(url).pathname;
      seen.push(url.replace("http://api.test", ""));
      return path in answers
        ? new Response(JSON.stringify(answers[path]), { status: 200 })
        : new Response(JSON.stringify({ error: { code: "not_found", message: "no such pot" } }), { status: 404 });
    };
    const api = createPotApi({ base: "http://api.test/", fetch: fake });
    expect(await api.listPots({ closed: true, limit: 5 })).toHaveLength(1);
    expect((await api.getPot(ADDR, 2)).as_of_slot).toBe("950");
    expect(await api.getWalletPots(OTHER, { limit: 10 })).toHaveLength(1);
    await expect(api.getPotWin("sig.0.1")).rejects.toMatchObject({ code: "not_found", status: 404 });
    expect(seen).toEqual([
      "/api/v1/pots?closed=true&limit=5",
      `/api/v1/pots/${ADDR}?opening=2`,
      `/api/v1/wallets/${OTHER}/pot-entries?limit=10`,
      "/api/v1/pot-wins/sig.0.1",
    ]);
  });
});
