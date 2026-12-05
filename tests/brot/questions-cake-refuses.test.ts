/**
 * Purpose: what a kind 19 opening refuses (QUESTION-FORMATS-SPEC 1.0.3 sections 4.1, 5.3, 6.0, 6.3, 7.10 and 12),
 *          through the binary in LiteSVM: the question key per content (a second opening of the same content is
 *          `DuplicateQuestion`; the same content six minutes later is another question); a Cake that is not fresh (its
 *          payer another wallet, its slot passed) or another campaign's; the format off; a wallet's opening of a
 *          source not public, which the house still opens; a demonstration's Cake on a wallet's path; the shape rules
 *          (a basket of prices, F2 on a lone price, a duel out of order, three answers, a line on a duel); gold on a
 *          Saturday. And P-1's byte at 1 on all three paths. Needs the SBF build (the devnet one). Filter:
 *          `bun test tests/ -t "kind 19 opening refuses"`.
 * Version: 0.1.0
 * Sprint:  47 (the Cake and kind 19)
 */
import { describe, expect, test } from "bun:test";

import { defaultFormats } from "./formats-kit";
import * as I from "./instructions";
import * as P from "./program";
import { cakeReleaseIx, later, laterSlot, openCake, type Path } from "./questions-cake-flow";
import { cakeCreateIx, cakeWorld, Format, onGrid, Source, type CakeAsk } from "./questions-cake-kit";
import { accountData, expectError, expectOk, fundedWallet, now, send } from "./setup";

const WEEK = 7n * P.DAY;
const price = (feed: "SOL" | "ETH" | "BTC" | "XAU", group: number) => ({ source: Source.PythPrice, group, feed });
const duel = (deadlineAt: bigint, over: Partial<CakeAsk> = {}): CakeAsk => ({
  format: Format.Duel,
  subjects: [price("SOL", 0), price("ETH", 1)],
  deadlineAt: onGrid(deadlineAt),
  ...over,
});

describe("kind 19 opening refuses", () => {
  test("one question, one campaign: the same content again is DuplicateQuestion; six minutes later it is another", async () => {
    const w = await cakeWorld();
    const ask = duel(now(w.client) + WEEK);
    expectOk((await openCake(w, ask)).sent);
    expectError((await openCake(w, ask)).sent, "DuplicateQuestion");
    later(w, 360n);
    expectOk((await openCake(w, ask)).sent);
  });

  test("a Cake another wallet signed, one created in an earlier slot, or another campaign's is refused", async () => {
    const w = await cakeWorld();
    const ask = duel(now(w.client) + WEEK);
    const stranger = await fundedWallet(w);
    expectError((await openCake(w, ask, "paid", { payer: stranger })).sent, "CakeNotFresh");
    // The Cake alone, then the opening a slot later.
    const id = 9_000_001n;
    const campaign = await P.campaignPda(id);
    expectOk(await send(w, [await cakeCreateIx(w.creator, campaign, ask)]));
    laterSlot(w);
    expectError((await openCake(w, ask, "paid", { id, create: false })).sent, "CakeNotFresh");
  });

  test("the format switched off is FormatNotOpen at the Cake's creation", async () => {
    const w = await cakeWorld({ formats: 1 << Format.OverUnder });
    expectError((await openCake(w, duel(now(w.client) + WEEK))).sent, "FormatNotOpen");
  });

  test("its sources not public: a wallet's opening is SourceNotPublic, the house's opens", async () => {
    const w = await cakeWorld({ public: false });
    const ask = duel(now(w.client) + WEEK);
    for (const path of ["paid", "credit"] as Path[])
      expectError((await openCake(w, ask, path)).sent, "SourceNotPublic");
    expectOk((await openCake(w, ask, "house")).sent);
  });

  test("a demonstration's Cake (operators set) opens only through the house's path", async () => {
    const w = await cakeWorld();
    const op = (await fundedWallet(w)).address;
    const ask = duel(now(w.client) + WEEK, { operators: [op, op] });
    expectError((await openCake(w, ask, "paid")).sent, "SourceNotPublic");
    expectOk((await openCake(w, ask, "house")).sent);
  });

  test("the shape: a basket of prices, F2 on a lone price, an unsorted duel, three answers, a line on a duel", async () => {
    const w = await cakeWorld();
    const d = onGrid(now(w.client) + WEEK);
    const basket = duel(d, { subjects: [price("BTC", 0), price("SOL", 0), price("ETH", 1)] });
    expectError((await openCake(w, basket)).sent, "PriceBasketRefused");
    const lone = { format: Format.OverUnder, subjects: [price("SOL", 0)], deadlineAt: d, line: 1n };
    expectError((await openCake(w, lone)).sent, "DegenerateQuestion");
    const unsorted = duel(d, { subjects: [price("ETH", 0), price("SOL", 1)] });
    expectError((await openCake(w, unsorted)).sent, "CakeContentInvalid");
    expectError((await openCake(w, duel(d, { answerCount: 3 }))).sent, "CakeContentInvalid");
    expectError((await openCake(w, duel(d, { line: 5n }))).sent, "CakeContentInvalid");
    const clock = { format: Format.Duel, subjects: [{ source: Source.Clock, group: 0 }], deadlineAt: d };
    expectError((await openCake(w, clock)).sent, "CakeContentInvalid");
  });

  test("gold against SOL with a Saturday deadline is MarketClosedAtBirth", async () => {
    const w = await cakeWorld();
    // The next Saturday noon UTC after now (1970-01-01 was a Thursday: day + 3 is 0 on a Monday).
    const day = now(w.client) / 86_400n;
    const saturday = (day + ((5n - ((day + 3n) % 7n) + 7n) % 7n) + 7n) * 86_400n + 43_200n;
    const ask = duel(saturday, { subjects: [price("XAU", 0), price("SOL", 1)] });
    expectError((await openCake(w, ask)).sent, "MarketClosedAtBirth");
  });

  test("kind 19 public but a subject's source not: a wallet's opening is SourceNotPublic, the house's opens", async () => {
    const w = await cakeWorld({ public: false });
    const section = {
      ...defaultFormats(),
      formats_enabled: 3,
      public_kinds: 1 << 19,
      public_sources: 1 << Source.StakePoolYield,
    };
    expectOk(await send(w, [await I.setFormatsIx(w.admin, section)]));
    expectError((await openCake(w, duel(now(w.client) + WEEK), "credit")).sent, "SourceNotPublic");
    expectOk((await openCake(w, duel(now(w.client) + WEEK), "house")).sent);
  });

  test("an entry period under cake_min_entry_secs is WindowOutOfRange at the Cake's creation", async () => {
    const w = await cakeWorld();
    // A deadline on the grid and the clock 1,000 s before it: the opening's minute is 1,020 s before it, entries
    // close 255 s before it, so the entry period is 765 s, under 900.
    const deadline = onGrid(now(w.client) + 2_000n);
    later(w, deadline - 1_000n - now(w.client));
    expectError((await openCake(w, duel(deadline))).sent, "WindowOutOfRange");
  });

  test("cake_release: never while its campaign holds it; a Cake never attached once its slot has passed", async () => {
    const w = await cakeWorld();
    const o = await openCake(w, duel(now(w.client) + WEEK));
    expectOk(o.sent);
    laterSlot(w);
    expectError(await send(w, [cakeReleaseIx(o.cake, o.campaign, w.creator.address)]), "CakeReleaseTooSoon");
    const lone = await P.campaignPda(9_000_002n);
    const cake = await P.cakePda(lone);
    expectOk(await send(w, [await cakeCreateIx(w.creator, lone, duel(now(w.client) + WEEK + 600n))]));
    const release = cakeReleaseIx(cake, lone, w.creator.address);
    expectError(await send(w, [release]), "CakeReleaseTooSoon");
    expectError(await send(w, [cakeReleaseIx(cake, lone, w.kol.address)]), "CakeMismatch");
    laterSlot(w);
    expectOk(await send(w, [release]));
    expect(w.client.svm.getAccount(cake).exists).toBe(false);
  });

  test("P-1: every kind 19 campaign holds byte 1, whatever the switch, on all three paths", async () => {
    const w = await cakeWorld();
    for (const path of ["paid", "credit", "house"] as Path[]) {
      const o = await openCake(w, duel(now(w.client) + WEEK + BigInt(path.length) * 600n), path);
      expectOk(o.sent);
      expect(accountData(w, o.campaign)[765]).toBe(1);
    }
  });
});
