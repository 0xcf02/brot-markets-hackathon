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

function clockRpc(): R.SolanaRpc {
  const data = new Uint8Array(40);
  new DataView(data.buffer).setBigUint64(0, 100n, true);
  new DataView(data.buffer).setBigInt64(32, NOW, true);
  const owner = "Sysvar1111111111111111111111111111111111111";
  const value = { data: [Buffer.from(data).toString("base64"), "base64"], owner };
  return { getAccountInfo: () => ({ send: async () => ({ value }) }) } as unknown as R.SolanaRpc;
}

describe("a closed pot's page (continued)", () => {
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
