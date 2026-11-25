/**
 * Purpose: a pot's opening (QUESTION-FORMATS-SPEC 1.0.5 sections 4.1, 4.2, 5.1, 6.0, 7.1, 8.2 and 12; I26), through the
 *          binary in LiteSVM: the three paths (paid at a tier, a partner's credit, the house) in SOL and in USDC with
 *          what each pays, copies and counts; the question key (a second opening of the same content refused, a
 *          baseline format opened twice six minutes apart two questions, each currency its own); and every refusal
 *          of the opening with its own error. Needs the SBF build. Filter: `bun test tests/ -t "pot opening"`.
 * Version: 0.1.0
 * Sprint:  49 (the pot's accounts, opening, joins and review)
 */
import { describe, expect, test } from "bun:test";

import { readConfig } from "./flows";
import { readCredits } from "./free-openings";
import * as I from "./instructions";
import * as P from "./program";
import { later } from "./questions-cake-flow";
import { Format, Source } from "./questions-cake-kit";
import { readCake } from "./questions-cake-read";
import { booksEqualVault, held } from "./questions-pot-flow";
import { ask, openPot, potAddresses, potOpenIx, potWorld, readPot, type Path } from "./questions-pot-kit";
import { balance, expectError, expectOk, fundedWallet, now, send } from "./setup";
import { USD, usdcOf } from "./usdc-support";

const openCount = async (w: Parameters<typeof readConfig>[0]) => Number((await readConfig(w)).open_campaigns);

describe("pot opening", () => {
  for (const usdc of [false, true]) {
    test(`the three paths in ${usdc ? "USDC" : "SOL"}: what each pays, copies and counts`, async () => {
      const w = await potWorld();
      const before = await openCount(w);
      // Three questions: rises most, falls most, and another deadline.
      const asks = [
        ask(w, { usdc }),
        ask(w, { usdc, orderDesc: 1 }),
        ask(w, { usdc, deadlineAt: ask(w).deadlineAt + 300n }),
      ];
      const paths: Path[] = ["paid", "credit", "house"];
      const pots = [];
      for (const [i, path] of paths.entries()) {
        const opener = path === "paid" ? w.creator : path === "credit" ? w.kol : w.opener;
        const funds = usdc ? await usdcOf(w, opener.address) : 0n;
        const o = await openPot(w, asks[i]!, path);
        expectOk(o.sent);
        const pot = readPot(w, o.pot);
        const paid = (pot.prize_lamports as bigint) + (pot.opening_fee as bigint);
        expect([pot.origin, pot.creator, pot.flags]).toEqual([
          i,
          opener.address,
          (i === 2 ? 1 : i === 1 ? 2 : 0) | (usdc ? 4 : 0),
        ]);
        expect(paid > 0n).toBe(path === "paid");
        expect(held(w, o)).toBe(paid);
        expect(booksEqualVault(w, o)).toBe(true);
        if (usdc) expect(funds - (await usdcOf(w, opener.address))).toBe(path === "paid" ? 500n * USD : 0n);
        expect(pot.tier).toBe(path === "house" ? P.Tier.None : P.Tier.Loaf);
        // The Loaf's share for a wallet; the config's house share for the house, above zero (section 7.1).
        expect(pot.creator_share_bps).toBe(100);
        expect(pot.min_entry_lamports > 0n).toBe(true);
        // A house pot with no operator key is no demonstration (ORCH 2026-11-25); the pot's own flag says house.
        expect(readCake(w, o.cake).flags).toBe(0);
        pots.push(o.pot);
      }
      expect(new Set(pots).size).toBe(3);
      // A paid and a credit pot count as open; a house pot does not (I7′). The credit is spent.
      expect((await openCount(w)) - before).toBe(2);
      expect((await readCredits(w, w.kol.address))?.loaf).toBe(9);
    });
  }

  test("one question, one pot: the same content is refused while it is open; six minutes later it is another question", async () => {
    const w = await potWorld();
    const a = ask(w);
    const first = await openPot(w, a);
    expectOk(first.sent);
    // The same content again, by anyone, on any path, in the same five minutes.
    expectError((await openPot(w, a)).sent, "DuplicateQuestion");
    expectError((await openPot(w, a, "credit")).sent, "DuplicateQuestion");
    expectError((await openPot(w, a, "house")).sent, "DuplicateQuestion");
    later(w, 60n);
    expectError((await openPot(w, a, "paid", { at: first })).sent, "DuplicateQuestion");
    // The other currency, the other direction and another deadline are other questions.
    const others = [
      { ...a, usdc: true },
      { ...a, orderDesc: 1 },
      { ...a, deadlineAt: a.deadlineAt + 300n },
    ];
    for (const other of others) expectOk((await openPot(w, other, "house")).sent);
    // Six minutes on, F4 measures another period: a second question, at another address.
    later(w, 300n);
    const second = await openPot(w, a);
    expectOk(second.sent);
    expect(second.pot).not.toBe(first.pot);
    expect((readPot(w, second.pot).opens_at as bigint) - (readPot(w, first.pot).opens_at as bigint)).toBe(360n);
    // A client that derived another key is told so: the pot's slot is not the key's.
    const third = { ...a, deadlineAt: a.deadlineAt + 600n };
    const wrong = await potAddresses({ ...third, orderDesc: 1 }, now(w.client));
    const right = await potAddresses(third, now(w.client));
    expectError(
      (await openPot(w, third, "paid", { at: { ...right, pot: wrong.pot, cake: wrong.cake } })).sent,
      "PdaMismatch",
    );
    expectError((await openPot(w, third, "paid", { at: { ...right, cake: wrong.cake } })).sent, "PdaMismatch");
    expectError((await openPot(w, third, "paid", { at: { ...right, vault: wrong.vault } })).sent, "PdaMismatch");
    expectError((await openPot(w, third, "paid", { at: { ...right, question: wrong.question } })).sent, "PdaMismatch");
  });

  test("the shape's refusals: only F4 on prices, three to eight answers, canonical order, nothing unread", async () => {
    const w = await potWorld({ formats: 511 });
    const base = ask(w);
    const price = (feed_index: number, more: Record<string, number> = {}) => ({
      source: Source.PythPrice,
      feed_index,
      ...more,
    });
    const sorted = [price(0), price(3), price(1)];
    const refuse = async (over: object, name: Parameters<typeof expectError>[1]) =>
      expectError((await openPot(w, { ...base, ...over })).sent, name);
    await refuse({ subjects: sorted.slice(0, 2) }, "DegenerateQuestion");
    await refuse({ subjects: sorted.slice(0, 1) }, "CakeContentInvalid");
    await refuse({ subjects: sorted, answerCount: 4 }, "CakeContentInvalid");
    await refuse({ subjects: [...sorted, price(1)], subjectCount: 3, answerCount: 3 }, "CakeContentInvalid");
    await refuse({ subjects: [price(0), price(3), { source: Source.Clock }] }, "SubjectsNotComparable");
    await refuse(
      { subjects: [Source.Clock, Source.Clock, Source.Clock].map((source) => ({ source })) },
      "CakeContentInvalid",
    );
    await refuse({ subjects: [price(0), price(3), price(1, { group: 1 })] }, "CakeContentInvalid");
    await refuse({ subjects: [price(0), price(3), price(1, { direction: 1 })] }, "CakeContentInvalid");
    await refuse({ subjects: [price(3), price(0), price(1)] }, "CakeContentInvalid");
    await refuse({ subjects: [price(0), price(0), price(1)] }, "CakeContentInvalid");
    await refuse({ subjects: [price(0), price(3), price(200)] }, "FeedNotOnList");
    await refuse({ subjects: [price(0), price(3), price(6)] }, "FeedNotOnList");
    await refuse({ values: [1n] }, "CakeContentInvalid");
    await refuse({ values: [0n, 0n, 0n, 0n, 0n, 0n, 0n, 9n] }, "CakeContentInvalid");
    await refuse({ epochStart: 1n }, "CakeContentInvalid");
    await refuse({ deadlineAt: base.deadlineAt + 1n }, "CakeContentInvalid");
    await refuse({ deadlineAt: now(w.client) + 300n - (now(w.client) % 300n) }, "DurationTooShort");
    for (const format of [Format.OverUnder, Format.Duel, 3, 5, 6, 7]) await refuse({ format }, "CakeContentInvalid");
    // A race and a guess are refused as pairs here; the host test pins their values (pot_question_key.rs).
    await refuse({ format: 4, values: [0n, 0n, 0n, 0n, 1n] }, "CakeContentInvalid");
    await refuse({ format: 8, values: [0n, 0n, 0n, 1n] }, "CakeContentInvalid");
    await refuse({ format: 9 }, "FormatNotOpen");
    expectOk((await openPot(w, base)).sent);
  });

  test("who opens, the switches and the terms: each refusal with its own error", async () => {
    const w = await potWorld();
    const a = ask(w);
    const open = (path: Path, o = {}) => openPot(w, a, path, o).then((r) => r.sent);
    expectError(await open("paid", { opener: w.team }), "TeamKeyOpensHouse");
    expectError(await open("paid", { opener: w.admin }), "AdminOpensNoCampaign");
    expectError(await open("house", { opener: w.creator }), "NotHouseOpener");
    expectError(await open("house", { opener: w.admin }), "NotHouseOpener");
    expectError(await open("credit", { opener: w.creator }), "NoCredit");
    expectError(await open("paid", { origin: P.Origin.House }), "BadInstructionData");
    expectError(await open("paid", { origin: 3 }), "BadInstructionData");
    expectError(await open("paid", { tier: P.Tier.None }), "TierUnknown");
    expectError(await open("paid", { tier: 4 }), "TierUnknown");
    expectError(await open("paid", { currency: 2 }), "CurrencyUnknown");
    expectError(await open("paid", { version: 999 }), "CreationParamsChanged");
    expectError(await open("house", { version: 999 }), "CreationParamsChanged");
    expectError(await open("paid", { maxLamports: 1n }), "OpeningAboveMaxLamports");
    // A SOL pot takes no token tail; a USDC one needs its own.
    expectError(await open("paid", { extra: [P.SPL_TOKEN_PROGRAM_ID] }), "TokenTailNotExpected");
    expectError((await openPot(w, { ...a, usdc: true }, "paid", { currency: 0 })).sent, "TokenTailNotExpected");
    expectError((await openPot(w, a, "paid", { currency: 1 })).sent, "TokenTailMissing");
    // A poor wallet's opening moves nothing.
    const poor = await fundedWallet(w, 1n);
    const before = balance(w, poor.address);
    expect((await open("paid", { opener: poor })).ok).toBe(false);
    expect(balance(w, poor.address)).toBe(before);

    // The format off, the source not public (a wallet's only), the section unset.
    const off = await potWorld({ formats: 3 });
    expectError((await openPot(off, ask(off))).sent, "FormatNotOpen");
    expectError((await openPot(off, ask(off), "house")).sent, "FormatNotOpen");
    const closed = await potWorld({ public: false });
    expectError((await openPot(closed, ask(closed))).sent, "SourceNotPublic");
    expectError((await openPot(closed, ask(closed), "credit")).sent, "SourceNotPublic");
    expectOk((await openPot(closed, ask(closed), "house")).sent);
    expect(I.setFormatsIx).toBeDefined();
    expect(await potOpenIx(w, a)).toBeDefined();
  });
});
