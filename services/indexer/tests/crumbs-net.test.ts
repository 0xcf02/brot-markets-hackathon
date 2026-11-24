/**
 * Purpose: Crumbs on a wallet's net loss over a question, from a cutoff (src/crumbs-net.ts, src/crumbs-inputs.ts;
 *          QUESTION-FORMATS-SPEC 1.0.2 section 7.6, Q-17 [FD 2026-11-16]): with the cutoff unset, or after the
 *          resolution, every row is byte for byte today's (past results do not move); at or before it, a wallet on both
 *          sides is netted (its losing joins less what its winning joins gained, in lamports and in each join's USD), a
 *          wallet that made money keeps a row of zero, a wallet on one side keeps today's row, and a missing price on a
 *          netted wallet holds it; the cutoff's variable; and the ranking point, one per question only when every entry
 *          won, which today's rule already is (the SDK's `pointsTable`), unchanged. Pure.
 * Version: 0.1.0
 * Sprint:  46 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { pointsTable, type DecodedEvent } from "@brot/sdk/read";

import type { CampaignRow } from "../src/campaign-row";
import { crumbsInputs } from "../src/crumbs-inputs";
import { netCutoffOf } from "../src/crumbs-net";
import type { Placed, Row } from "../src/project-entries";
import { ADDR, entry, finalized, opened, resolved } from "./fake-chain";

const SOL = 1_000_000_000n;
const C = ADDR(2);
const [A, B, D] = [ADDR(4), ADDR(5), ADDR(6)];
const RESOLVED_AT = 1_800_000_000n;
const row = { address: C, opening: 1, settle_mode: "Split", outcome: "Yes" } as CampaignRow;

/** A join of `baker` on `side` for `sol` SOL at US$200 a SOL, on time unless said otherwise. */
const join = (baker: string, side: "Yes" | "No", sol: number, over: Partial<Row> = {}): Row => ({
  ...{ baker, side, amount: String((BigInt(sol * 10) * SOL) / 10n), late: 0, is_seeder: 0, is_voucher: 0 },
  ...{ price_missing: 0, usd_micros: String(BigInt(sol * 200) * 1_000_000n) },
  ...over,
});

const placed = (name: string, data: Record<string, unknown>): Placed =>
  ({
    event: { name, data, key: { signature: "s", ixIndex: 0, innerIndex: 0 }, slot: 9n, blockTime: null },
    place: [9, 0, 0, 0],
  }) as never;

/** V = 3 SOL on YES (A 2, B 1), L = 4 SOL on NO (B 2, D 2); 10% fee: winners share D = 6.6 SOL. */
const events = [
  placed("CampaignResolved", { ...resolved(C, 3n, 1).data, resolvedAt: RESOLVED_AT }),
  placed("CampaignFinalized", {
    ...finalized(C, 4n, 1).data,
    winningTotal: 3n * SOL,
    distributable: (66n * SOL) / 10n,
  }),
];
const ENTRIES = [join(A, "Yes", 2), join(B, "Yes", 1), join(B, "No", 2), join(D, "No", 2)];
const of = (rows: Row[], baker: string) => rows.find((r) => r.baker === baker)!;

describe("Crumbs on the net loss, from the cutoff", () => {
  test("unset, or after the resolution: every row is today's, byte for byte", () => {
    const today = crumbsInputs(row, ENTRIES, events);
    expect(crumbsInputs(row, ENTRIES, events, null)).toEqual(today);
    expect(crumbsInputs(row, ENTRIES, events, Number(RESOLVED_AT) + 1)).toEqual(today);
    expect(of(today, B)).toMatchObject({
      losing_lamports: String(2n * SOL),
      usd_micros: "400000000",
      state: "counted",
    });
  });

  test("at or before it: a wallet on both sides counts its losing joins less what its winning ones gained", () => {
    const rows = crumbsInputs(row, ENTRIES, events, Number(RESOLVED_AT));
    // B: 2 SOL lost; 1 SOL won paid 2.2 SOL, a 1.2 SOL gain: 0.8 SOL net, US$400 − US$240 = US$160.
    expect(of(rows, B)).toMatchObject({
      losing_lamports: String((8n * SOL) / 10n),
      usd_micros: "160000000",
      state: "counted",
    });
    // D lost on one side only: today's row.
    expect(of(rows, D)).toEqual(of(crumbsInputs(row, ENTRIES, events), D));
    expect(rows.find((r) => r.baker === A)).toBeUndefined();
  });

  test("a wallet that made money over the question keeps a row of zero", () => {
    const entries = [join(A, "Yes", 2), join(B, "Yes", 1), join(B, "No", 0.5), join(D, "No", 3.5)];
    expect(of(crumbsInputs(row, entries, events, 1), B)).toMatchObject({
      losing_lamports: "0",
      usd_micros: "0",
      state: "counted",
    });
  });

  test("a netted wallet with a join the program did not price is held, never filled at a guess", () => {
    const entries = [
      join(A, "Yes", 2),
      join(B, "Yes", 1, { price_missing: 1, usd_micros: "0" }),
      join(B, "No", 2),
      join(D, "No", 2),
    ];
    const b = of(crumbsInputs(row, entries, events, 1), B);
    expect([b.state, b.reason]).toEqual(["held", "netting needs the price of 1 join(s) the program did not value"]);
    expect(of(crumbsInputs(row, entries, events), B).state).toBe("counted");
  });

  test("seeder, voucher-funded and late winning joins neither earn nor offset", () => {
    for (const over of [{ is_seeder: 1 }, { is_voucher: 1 }, { late: 1 }]) {
      const entries = [join(A, "Yes", 2), join(B, "Yes", 1, over), join(B, "No", 2), join(D, "No", 2)];
      expect(of(crumbsInputs(row, entries, events, 1), B)).toEqual(of(crumbsInputs(row, entries, events), B));
    }
  });

  test("the cutoff's variable: unset or empty is null; anything but whole positive seconds stops the start", () => {
    expect([netCutoffOf(undefined), netCutoffOf(" "), netCutoffOf("1800000000")]).toEqual([null, null, 1_800_000_000]);
    for (const bad of ["0", "-1", "1.5", "soon"]) expect(() => netCutoffOf(bad)).toThrow("INDEXER_CRUMBS_NET_FROM");
  });
});

describe("the ranking point: one per question, only when every entry won (section 7.6)", () => {
  test("today's rule already: both sides score nothing, two winning entries score once", () => {
    const tied = (e: { name: string; data: Record<string, unknown> }, seq: number) =>
      ({
        ...e,
        key: { signature: `s${seq}`, ixIndex: 0, innerIndex: 0 },
        slot: BigInt(seq),
        blockTime: null,
      }) as DecodedEvent;
    const chain = [
      opened(C),
      entry(C, 1n, A, 0, SOL, [SOL, 0n]),
      entry(C, 2n, A, 0, SOL, [2n * SOL, 0n]),
      entry(C, 3n, B, 0, SOL, [3n * SOL, 0n]),
      entry(C, 4n, B, 1, SOL, [3n * SOL, SOL]),
      entry(C, 5n, D, 1, SOL, [3n * SOL, 2n * SOL]),
      resolved(C, 6n, 1),
      finalized(C, 7n, 1),
    ].map(tied);
    const points = Object.fromEntries(pointsTable(chain, new Map()).map((r) => [r.wallet, r.points]));
    expect(points).toEqual({ [A]: 1, [B]: 0, [D]: 0 });
  });
});
