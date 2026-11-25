/**
 * Purpose: `validatePotOpen` (read/validate/pot-open.ts) and the builders' bytes against the binary
 *          (QUESTION-FORMATS-SPEC 1.0.5 sections 4.1, 5.1, 6.0, 7.1, 7.9 and 12): each question fed to both from the same
 *          LiteSVM world (./pot-open-both.ts), the SDK's verdict against the kit's `pot_open` or `house_pot_open`
 *          (hand-built, so the test holds the program and not a builder), the accepted opening and every refusal a wallet
 *          or the house can reach with its error; and the SDK's own builders, sent as the preparation builds them,
 *          accepted by the program at the key the SDK derived, in SOL, in USDC and as a house pot. Needs the SBF build.
 *          Filter: `bun test tests/ -t "pot opening in the SDK"`.
 * Version: 0.1.0
 * Sprint:  49 (lane qw)
 */
import { describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";
import { Format, SubjectSource } from "@brot/sdk/read";
import { buildHousePotOpen, buildPotOpen } from "@brot/sdk/tx";

import * as I from "../brot/instructions";
import * as P from "../brot/program";
import { potWorld, readPot, type Path } from "../brot/questions-pot-kit";
import { expectOk, now, send } from "../brot/setup";
import { base, both, price, raw, THREE, type Over } from "./pot-open-both";
describe("a pot opening in the SDK's mirror", () => {
  test("the question's shape and fields: each refusal as the program's, in its order", async () => {
    const opened = await potWorld();
    expect(await both(opened, base(opened))).toEqual({ sdk: "accepted", program: "accepted" });
    expect(await both(opened, base(opened))).toEqual({ sdk: "DuplicateQuestion", program: "DuplicateQuestion" });
    // A world where nothing is open: the kit names a pot by its default question, so no refusal meets its Cake.
    const w = await potWorld({ formats: 511 });
    const soon = now(w.client) + 300n - (now(w.client) % 300n);
    const cases: [Partial<R.PotAsk>, R.BrotErrorName][] = [
      [{ subjects: THREE.slice(0, 2), answerCount: 2 }, "DegenerateQuestion"],
      [{ subjects: THREE.slice(0, 1), answerCount: 1 }, "CakeContentInvalid"],
      [{ answerCount: 4 }, "CakeContentInvalid"],
      [{ subjects: [THREE[0]!, THREE[1]!, { source: SubjectSource.Clock }] }, "SubjectsNotComparable"],
      [{ subjects: [THREE[0]!, THREE[1]!, price(1, { group: 1 })] }, "CakeContentInvalid"],
      [{ subjects: [THREE[0]!, THREE[1]!, price(1, { direction: 1 })] }, "CakeContentInvalid"],
      [{ subjects: [THREE[1]!, THREE[0]!, THREE[2]!] }, "CakeContentInvalid"],
      [{ subjects: [THREE[0]!, THREE[0]!, THREE[2]!] }, "CakeContentInvalid"],
      [{ subjects: [THREE[0]!, THREE[1]!, price(200)] }, "FeedNotOnList"],
      [{ subjects: [THREE[0]!, THREE[1]!, price(6)] }, "FeedNotOnList"],
      [{ values: [1n] }, "CakeContentInvalid"],
      [{ values: [0n, 0n, 0n, 0n, 0n, 0n, 0n, 9n] }, "CakeContentInvalid"],
      [{ epochStart: 1n }, "CakeContentInvalid"],
      [{ deadlineAt: base(w).deadlineAt + 1n }, "CakeContentInvalid"],
      [{ deadlineAt: soon }, "DurationTooShort"],
      [{ format: Format.OverUnder }, "CakeContentInvalid"],
      [{ format: Format.Race, values: [0n, 0n, 0n, 0n, 1n] }, "CakeContentInvalid"],
      [{ format: 9 as Format }, "FormatNotOpen"],
    ];
    for (const [over, error] of cases) expect(await both(w, base(w, over))).toEqual({ sdk: error, program: error });
  });

  test("who opens, the switches, the terms and the currency: each refusal as the program's", async () => {
    const w = await potWorld();
    const a = base(w);
    const cases: [Path, Over, R.BrotErrorName][] = [
      ["paid", { opener: w.team }, "TeamKeyOpensHouse"],
      ["paid", { opener: w.admin }, "AdminOpensNoCampaign"],
      ["house", { opener: w.creator }, "NotHouseOpener"],
      ["house", { opener: w.admin }, "NotHouseOpener"],
      ["credit", { opener: w.creator }, "NoCredit"],
      ["paid", { tier: P.Tier.None }, "TierUnknown"],
      ["paid", { tier: 4 }, "TierUnknown"],
      ["paid", { currency: 2 }, "CurrencyUnknown"],
      ["paid", { version: 999 }, "CreationParamsChanged"],
      ["house", { version: 999 }, "CreationParamsChanged"],
      ["paid", { maxLamports: 1n }, "OpeningAboveMaxLamports"],
    ];
    for (const [path, over, error] of cases)
      expect(await both(w, a, path, over)).toEqual({ sdk: error, program: error });
    const off = await potWorld({ formats: 3 });
    for (const path of ["paid", "house"] as const)
      expect(await both(off, base(off), path)).toEqual({ sdk: "FormatNotOpen", program: "FormatNotOpen" });
    const paused = await potWorld();
    expectOk(await send(paused, [await I.pauseEntriesIx(paused.team)]));
    for (const path of ["paid", "house"] as const)
      expect(await both(paused, base(paused), path)).toEqual({ sdk: "OpenWhilePaused", program: "OpenWhilePaused" });
    const closed = await potWorld({ public: false });
    for (const path of ["paid", "credit"] as const)
      expect(await both(closed, base(closed), path)).toEqual({ sdk: "SourceNotPublic", program: "SourceNotPublic" });
    expect(await both(closed, base(closed), "house")).toEqual({ sdk: "accepted", program: "accepted" });
    // The credit path with a record, and the house's, accepted.
    expect(await both(w, base(w, { deadlineAt: a.deadlineAt + 300n }), "credit")).toEqual({
      sdk: "accepted",
      program: "accepted",
    });
    expect(await both(w, base(w, { deadlineAt: a.deadlineAt + 600n }), "house")).toEqual({
      sdk: "accepted",
      program: "accepted",
    });
  });

  test("the SDK's own builders, sent as the preparation sends them, open the pot at the SDK's key", async () => {
    for (const usdc of [false, true]) {
      const w = await potWorld();
      const config = R.decodeGlobalConfig(raw(w, await P.configPda())!);
      const t = now(w.client);
      for (const path of ["paid", "house"] as const) {
        const a = base(w, { deadlineAt: base(w).deadlineAt + (path === "paid" ? 0n : 300n) });
        const currency = usdc ? 1 : 0;
        const key = R.potKeyOf(a, currency, t, "devnet");
        const common = {
          ask: a,
          questionKey: key,
          expectedParamsVersion: config.paramsVersion,
          usdc: usdc ? w.usdc : undefined,
        };
        const ix =
          path === "paid"
            ? await buildPotOpen({
                creator: w.creator,
                tier: P.Tier.Loaf,
                maxLamports: usdc ? 500_000_000n : 10n * P.SOL,
                ...common,
              })
            : await buildHousePotOpen({ opener: w.opener, ...common });
        expectOk(await send(w, [ix]));
        const pot = readPot(w, await R.potAddress(key));
        expect([pot.creator, pot.currency, pot.answer_count]).toEqual([
          (path === "paid" ? w.creator : w.opener).address,
          currency,
          3,
        ]);
      }
    }
  });
});
