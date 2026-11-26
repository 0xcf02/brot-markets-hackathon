/**
 * Purpose: a pot's life through the indexer to its routes (QUESTION-FORMATS-SPEC 1.0.5 sections 7.2 to 7.9 and 9; Sprint
 *          50, lane qs): a pot of three prices and "none" opened by a wallet, two bakers on several answers, the Cake's
 *          records and resolution under the pot's own `seq`, the review, the snapshot, every settlement and the close,
 *          each landed as the program writes it on the fake chain. The pot route names the question from the kept opening
 *          and serves every answer in the question's own order, empty ones included; the open and closed lists, a
 *          wallet's rows and a shared win answer from the same events; nothing is final before `CakeResolved`; a pot
 *          with no kept opening names nothing and says `null` for what it cannot tell; the gap check covers the pot and
 *          its Cake as one. No cluster.
 * Version: 0.1.0
 * Sprint:  50 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { DEVNET_FEEDS, Format, PotSettleMode, SubjectSource, type PotAsk } from "@brot/sdk/read";

import { gapIn } from "../src/gaps";
import { get, indexed } from "./cake-born";
import { ADDR, SIG } from "./fake-chain";
import * as P from "./pot-chain";
import { CAKE, life } from "./pot-life";

const T = { A: P.BAKER_A, B: P.BAKER_B };

describe("a pot's route", () => {
  test("names the question, keeps every answer in its own order and says what was paid", async () => {
    const store = await indexed(life());
    const body = await get(store, `/api/v1/pots/${P.POT}`);
    expect(body).toMatchObject({ pot: P.POT, opening: 1, cake: CAKE, complete: true, house_demo: false });
    expect(body).toMatchObject({ phase: "closed", settle_mode: "Split", winners: [1], wallets: 2, cancelled: false });
    expect(body.names.format).toBe("MultipleChoice");
    expect(body.names.subjects.map((s: { key: string }) => s.key)).toEqual(
      [0, 1, 2].map((i) => DEVNET_FEEDS[i]![0].replace(/^0x/, "").toLowerCase()),
    );
    expect(body.names.answers.map((a: { kind: string }) => a.kind)).toEqual(["subject", "subject", "subject", "none"]);
    // R-2: every answer, the empty one too, in the question's order, never sorted by money.
    expect(body.pools).toEqual(["1000000000", "2000000000", "0", "500000000"]);
    expect(body.answer_books.map((a: { joins: number }) => a.joins)).toEqual([1, 2, 0, 1]);
    expect(body.answer_books[1]).toMatchObject({ pool: "2000000000", wallets: 1 });
    expect(body.records[0].baseline).toMatchObject({ value: "1000", exponent: -8, stale: false, final: true });
    expect(body.result).toMatchObject({ state: "Resolved", winners: [1], void_reason: null });
    expect(body.snapshot).toMatchObject({ mode: "Split", fee: "100000000", backstop: false });
    expect(body.settled).toMatchObject({ entries: 3, paid: "3200000000", fee_collected: "100000000" });
    expect(body.settled.closed).toMatchObject({ payer: P.OPENER, dust: "3" });
    expect(JSON.stringify(body)).not.toContain("observed");
  });

  test("nothing is final before the Cake is resolved, and the open list holds the pot until it closes", async () => {
    const store = await indexed(life("open"));
    const body = await get(store, `/api/v1/pots/${P.POT}`);
    expect(body).toMatchObject({ phase: "open", winners: null, result: null, snapshot: null, void_reason: null });
    expect((await get(store, "/api/v1/pots?closed=false")).items.map((i: { pot: string }) => i.pot)).toEqual([P.POT]);
    expect((await get(store, "/api/v1/pots?closed=true")).items).toEqual([]);
    const mid = await get(await indexed(life("resolved")), `/api/v1/pots/${P.POT}`);
    expect(mid).toMatchObject({ phase: "in_review", winners: [1], snapshot: null });
    expect(mid.records.every((r: { baseline: { final: boolean } }) => r.baseline.final)).toBe(true);
  });

  test("the closed list, a wallet's rows and a shared win answer from the same events", async () => {
    const store = await indexed(life());
    const closed = await get(store, "/api/v1/pots?closed=true");
    expect([closed.total, closed.items.length, closed.items[0].phase]).toEqual([1, 1, "closed"]);
    expect((await get(store, "/api/v1/pots?closed=false")).total).toBe(0);
    const a = await get(store, `/api/v1/wallets/${T.A}/pot-entries`);
    expect(a.items).toHaveLength(1);
    expect(a.items[0]).toMatchObject({ pot: P.POT, put_in: "2000000000", received: "3200000000", net: "1200000000" });
    expect(a.items[0].complete).toBe(true);
    expect(a.items[0].answers).toEqual([
      {
        ...{ answer: 1, amount: "2000000000", turbo: "0", joins: 2, paid: "3200000000", turbo_paid: "0" },
        ...{ net: "1200000000", voucher: "0", settlement: `${SIG("j")}.0.0` },
      },
    ]);
    const b = await get(store, `/api/v1/wallets/${T.B}/pot-entries`);
    expect(b.items[0].answers.map((x: { answer: number }) => x.answer)).toEqual([0, 3]);
    expect(b.items[0]).toMatchObject({ put_in: "1500000000", received: "0", net: "-1500000000", settled: true });
    expect(JSON.stringify(a)).not.toMatch(/usd|crumb|point/i);
    const win = await get(store, `/api/v1/pot-wins/${SIG("j")}.0.0`);
    expect(win).toMatchObject({ answer: 1, put: { amount: "2000000000" }, back: { amount: "3200000000" } });
    expect(win.pot).toMatchObject({ pot: P.POT, house_demo: false });
    // B's settlements paid nothing: no win.
    expect((await get(store, `/api/v1/pot-wins/${SIG("j")}.0.1`)).error.code).toBe("not_found");
  });

  test("a net is the result of the wallet's own money, never the event's: a voucher's principal is not its money", async () => {
    // A: 1 SOL from a voucher on answer 0 and 0.5 SOL of its own on answer 3, both lose. The program's `net` counts the
    // voucher's principal as A's money today (-1 SOL on answer 0); the route says what A lost of its own.
    const txs = [P.opening(P.askF4, CAKE)];
    const land = (letter: string, slot: number, ...events: Parameters<typeof P.landed>[2]) =>
      txs.push(P.landed(letter, slot, events, [P.POT, CAKE]));
    land("b", 11, P.joined(1n, T.A, 0, 1_000_000_000n, { flags: 4, index: 0 }));
    land("c", 12, P.joined(2n, T.A, 3, 500_000_000n, { flags: 0, index: 1 }));
    land("d", 40, P.resolvedCake(CAKE, 3n, 0b10));
    land("e", 41, P.finalized(4n, PotSettleMode.Split, 0b10));
    land("f", 42, P.entrySettled(5n, T.A, 0, 0n, 1_000_000_000n));
    land("g", 43, P.entrySettled(6n, T.A, 3, 0n, 500_000_000n));
    const row = (await get(await indexed(txs), `/api/v1/wallets/${T.A}/pot-entries`)).items[0];
    expect([row.put_in, row.received, row.net]).toEqual(["500000000", "0", "-500000000"]);
    expect(row.answers.map((x: { answer: number; net: string }) => [x.answer, x.net])).toEqual([
      [0, "0"],
      [3, "-500000000"],
    ]);
  });

  test("the gap check covers the pot and its Cake as one, and a missing event is a gap", async () => {
    const full = life();
    expect(gapIn(await indexed(full), P.POT)).toBe(false);
    const hole = full.filter((_, i) => i !== 5); // the Cake's baseline record, seq 5
    const store = await indexed(hole);
    expect(gapIn(store, P.POT)).toBe(true);
    expect((await get(store, `/api/v1/pots/${P.POT}`)).complete).toBe(false);
  });

  test("a pot whose opening is not kept names nothing; a house pot it cannot tell reads null", async () => {
    const txs = life("open");
    txs[0] = P.opening(P.askF4, CAKE, { kept: false, house: true });
    const body = await get(await indexed(txs), `/api/v1/pots/${P.POT}`);
    expect(body).toMatchObject({ names: null, house_demo: null, origin: "House" });
    expect(body.pools).toEqual(["1000000000", "2000000000", "0", "500000000"]);
    const paid = await get(await indexed([P.opening(P.askF4, CAKE, { kept: false })]), `/api/v1/pots/${P.POT}`);
    expect(paid).toMatchObject({ names: null, house_demo: false });
  });

  test("a house pot that names an operator key is a demonstration, a house pot with none is not", async () => {
    const demo = await get(await indexed(life("open", true)), `/api/v1/pots/${P.POT}`);
    expect(demo).toMatchObject({ house_demo: true, origin: "House" });
    const plain = await get(await indexed([P.opening(P.askF4, CAKE, { house: true })]), `/api/v1/pots/${P.POT}`);
    expect(plain.house_demo).toBe(false);
    expect(demo.names.answers).toHaveLength(4);
  });

  test("a house demonstration on curves names its subjects' accounts, found after the listed slots by the hash", async () => {
    // Question 68: which of five house curves graduates first, and "none": five accounts, six answers.
    const curves = [6, 7, 8, 9, 5].map((n) => ADDR(n));
    const ask = {
      format: Format.MultipleChoice,
      answerCount: 6,
      deadlineAt: P.DEADLINE,
      subjects: curves.map((account) => ({ source: SubjectSource.DbcGraduation, account: account as never })),
    } as PotAsk;
    for (const lead of [[], [ADDR(2)]]) {
      // A level format's live price account may come first: the window of accounts is the one whose hash is the event's.
      const open = P.opening(ask, CAKE, { house: true, operators: [P.SPONSOR as never], extra: [...lead, ...curves] });
      const body = await get(await indexed([open]), `/api/v1/pots/${P.POT}`);
      expect(body.house_demo).toBe(true);
      expect(body.names.subjects.map((s: { key: string }) => s.key)).toEqual(curves);
      expect(body.names.answers.map((a: { kind: string }) => a.kind)).toEqual([...Array(5).fill("subject"), "none"]);
    }
    // The accounts of another question do not rebuild the hash: nothing is named, the demonstration still known.
    const wrong = P.opening(ask, CAKE, {
      house: true,
      operators: [P.SPONSOR as never],
      extra: curves.slice().reverse(),
    });
    expect(await get(await indexed([wrong]), `/api/v1/pots/${P.POT}`)).toMatchObject({ names: null, house_demo: true });
  });

  test("a ranges question names its bounds and its unit", async () => {
    const body = await get(await indexed([P.opening(P.askF5, CAKE)]), `/api/v1/pots/${P.POT}`);
    expect(body.names).toMatchObject({ format: "Ranges", unit: "price", answer_count: 5 });
    expect(body.names.answers.map((a: { low: string | null; high: string | null }) => [a.low, a.high])).toEqual([
      [null, "6000"],
      ["6000", "7000"],
      ["7000", "8000"],
      ["8000", "9000"],
      ["9000", null],
    ]);
    expect(body.names.answers.every((a: { kind: string }) => a.kind === "range")).toBe(true);
  });

  test("an unknown pot, a bad address and a bad parameter are refused as every route refuses them", async () => {
    const store = await indexed(life("open"));
    expect((await get(store, "/api/v1/pots/11111111111111111111111111111115")).error.code).toBe("not_found");
    expect((await get(store, `/api/v1/pots/${P.POT}?opening=2`)).error.code).toBe("not_found");
    expect((await get(store, "/api/v1/pots/nope")).error.code).toBe("bad_address");
    expect((await get(store, "/api/v1/pots?closed=maybe")).error.code).toBe("bad_parameter");
    expect((await get(store, "/api/v1/pots?x=1")).error.code).toBe("unknown_parameter");
  });
});
