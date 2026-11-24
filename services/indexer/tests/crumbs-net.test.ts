/**
 * Purpose: Crumbs on a wallet's net loss over a question, from a cutoff (src/crumbs-net.ts, src/crumbs-inputs.ts;
 *          QUESTION-FORMATS-SPEC 1.0.2 section 7.6, Q-17 [FD 2026-11-16, applied]): with the cutoff unset, or after the
 *          resolution, every row is byte for byte today's (past results do not move); at or before it, each baker's
 *          gross count is capped at what it put in of its own less everything it received (its `EntrySettled`: the
 *          winning seeder and voucher-funded joins' payouts, the late refunds and the Turbo included), a wallet that
 *          made money keeps a row of zero, a baker who may have received something waits for its settlement, a cut
 *          row with an unpriced join is held; the cutoff's variable; and the ranking point, one per question only when
 *          every entry won, which today's rule already is (the SDK's `pointsTable`), unchanged. Pure.
 * Version: 0.2.0 (the fix round: the FD's words, red team M7)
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
const AT = Number(RESOLVED_AT);
const row = { address: C, opening: 1, settle_mode: "Split", outcome: "Yes" } as CampaignRow;
const sol = (n: number) => (BigInt(Math.round(n * 100)) * SOL) / 100n;

/** A join of `baker` on `side` for `n` SOL at US$200 a SOL, on time unless said otherwise. */
const join = (baker: string, side: "Yes" | "No", n: number, over: Partial<Row> = {}): Row => ({
  ...{ baker, side, amount: String(sol(n)), late: 0, is_seeder: 0, is_voucher: 0, turbo_amount: "0" },
  ...{ price_missing: 0, usd_micros: String(BigInt(Math.round(n * 200)) * 1_000_000n) },
  ...over,
});

const placed = (name: string, data: Record<string, unknown>): Placed =>
  ({
    event: { name, data, key: { signature: "s", ixIndex: 0, innerIndex: 0 }, slot: 9n, blockTime: null },
    place: [9, 0, 0, 0],
  }) as never;
const settled = (baker: string, amount: number, turbo = 0) =>
  placed("EntrySettled", { campaign: C, seq: 9n, baker, amount: sol(amount), turboAmount: sol(turbo) });

/** V = 3 SOL on YES (A 2, B 1), L = 4 SOL on NO (B 2, D 2); 10% fee: winners share D = 6.6 SOL (B is paid 2.2). */
const events = [
  placed("CampaignResolved", { ...resolved(C, 3n, 1).data, resolvedAt: RESOLVED_AT }),
  placed("CampaignFinalized", { ...finalized(C, 4n, 1).data, winningTotal: 3n * SOL, distributable: sol(6.6) }),
];
const ENTRIES = [join(A, "Yes", 2), join(B, "Yes", 1), join(B, "No", 2), join(D, "No", 2)];
const of = (rows: Row[], baker: string) => rows.find((r) => r.baker === baker)!;
const netOf = (entries: Row[], received: Placed[]) => of(crumbsInputs(row, entries, [...events, ...received], AT), B);

describe("Crumbs on the net loss, from the cutoff", () => {
  test("unset, or after the resolution: every row is today's, byte for byte", () => {
    const today = crumbsInputs(row, ENTRIES, events);
    const all = [...events, settled(A, 4.4), settled(B, 2.2), settled(D, 0)];
    expect(crumbsInputs(row, ENTRIES, all, null)).toEqual(today);
    expect(crumbsInputs(row, ENTRIES, all, AT + 1)).toEqual(today);
    expect(of(today, B)).toMatchObject({
      losing_lamports: String(2n * SOL),
      usd_micros: "400000000",
      state: "counted",
    });
  });

  test("at or before it: put in 3 SOL, received 2.2 SOL, so 0.8 SOL net, its USD scaled from US$400", () => {
    expect(netOf(ENTRIES, [settled(B, 2.2)])).toMatchObject({
      ...{ losing_lamports: String(sol(0.8)), usd_micros: "160000000", state: "counted", reason: null },
    });
  });

  test("a baker who may have received something waits for its settlement; a pure loser does not", () => {
    const rows = crumbsInputs(row, ENTRIES, events, AT);
    expect([of(rows, B).state, of(rows, B).reason]).toEqual([
      "held",
      "netted: waiting for its settlement (what it received)",
    ]);
    expect(of(rows, D)).toEqual(of(crumbsInputs(row, ENTRIES, events), D));
    expect(rows.find((r) => r.baker === A)).toBeUndefined();
  });

  test("a wallet that made money over the question keeps a row of zero", () => {
    const entries = [join(A, "Yes", 2), join(B, "Yes", 1), join(B, "No", 0.5), join(D, "No", 3.5)];
    expect(netOf(entries, [settled(B, 2.2)])).toMatchObject({
      losing_lamports: "0",
      usd_micros: "0",
      state: "counted",
    });
  });

  test("every receipt counts: a winning seeder join is its own money and its payout is received", () => {
    const entries = [join(A, "Yes", 2), join(B, "Yes", 1, { is_seeder: 1 }), join(B, "No", 2), join(D, "No", 2)];
    expect(netOf(entries, [settled(B, 2.2)])).toMatchObject({ losing_lamports: String(sol(0.8)), state: "counted" });
  });

  test("a voucher-funded winning stake is not put in, but its payout is received", () => {
    const entries = [join(A, "Yes", 2), join(B, "Yes", 1, { is_voucher: 1 }), join(B, "No", 2), join(D, "No", 2)];
    // Put in 2 SOL of its own, received 2.2: it made money over the question.
    expect(netOf(entries, [settled(B, 2.2)])).toMatchObject({ losing_lamports: "0", state: "counted" });
  });

  test("a late join refunded whole is put in and received: today's row", () => {
    const entries = [join(A, "Yes", 2), join(B, "Yes", 1, { late: 1 }), join(B, "No", 2), join(D, "No", 2)];
    expect(netOf(entries, [settled(B, 1)])).toEqual(of(crumbsInputs(row, entries, events), B));
  });

  test("Turbo: what it paid is put in, what it was paid is received", () => {
    const paid = [join(A, "Yes", 2), join(B, "Yes", 1, { turbo_amount: String(sol(0.1)) }), join(B, "No", 2)];
    // Put in 3.1, received 2.2 + 0.25 of Turbo: 0.65 SOL net.
    expect(netOf([...paid, join(D, "No", 2)], [settled(B, 2.2, 0.25)])).toMatchObject({
      losing_lamports: String(sol(0.65)),
    });
    // A pure loser with Turbo waits for its settlement too, then keeps today's row.
    const turboD = [...ENTRIES.slice(0, 3), join(D, "No", 2, { turbo_amount: String(sol(0.1)) })];
    expect(of(crumbsInputs(row, turboD, events, AT), D).state).toBe("held");
    expect(of(crumbsInputs(row, turboD, [...events, settled(D, 0)], AT), D)).toEqual(
      of(crumbsInputs(row, turboD, events), D),
    );
  });

  test("a row cut by netting with a losing join the program did not price is held, never filled at a guess", () => {
    const entries = [join(A, "Yes", 2), join(B, "Yes", 1), join(B, "No", 2, { price_missing: 1, usd_micros: "0" })];
    const b = netOf([...entries, join(D, "No", 2)], [settled(B, 2.2)]);
    expect([b.state, b.reason]).toEqual(["held", "netting needs the price of 1 join(s) the program did not value"]);
    expect(of(crumbsInputs(row, [...entries, join(D, "No", 2)], events), B).state).toBe("counted");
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
