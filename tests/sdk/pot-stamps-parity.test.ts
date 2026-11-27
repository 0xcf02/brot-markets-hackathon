/**
 * Purpose: the three house demonstrations on Meteora DBC curves in the SDK against the binary (QUESTION-FORMATS-SPEC 1.0.6 sections
 *          3.2, 6.8 to 6.10 and 7.9; Sprint 52, carried from 51): question 87 "which of two curves graduates first" (F8), question 91
 *          "on which day a curve graduates" (F9) and question 95 "how many of four curves graduate" (F10). `validatePotOpen`'s verdict
 *          and the program's, from the same LiteSVM world: the house opens each with an operator named, a paid opening is refused
 *          (`SourceNotPublic`), a house opening with no operator is refused (`CakeContentInvalid`), and a curve that graduated
 *          already makes the answer certain (`AnswerCertainAtBirth`). Needs the SBF build. Filter: `bun test tests/ -t "the house
 *          demonstrations on curves"`.
 * Version: 0.1.0
 * Sprint:  52 (lane qw)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner, type Address } from "@solana/kit";

import * as R from "@brot/sdk/read";
import { Format, SubjectSource } from "@brot/sdk/read";

import { cakeResolveIx } from "../brot/questions-cake-flow";
import { readCake } from "../brot/questions-cake-read";
import { book } from "../brot/questions-new-kit";
import { ask, PotFormat, potWorld, ZERO } from "../brot/questions-pot-kit";
import { curves, DAY, FORMATS, graduate, opened, writeCurve, type World } from "../brot/questions-new-stamps-kit";
import { expectOk, now, send, setTime } from "../brot/setup";
import { both, raw } from "./pot-open-both";

type Kind = "race" | "when" | "count";
const FORMAT: Record<Kind, Format> = { race: Format.Race, when: Format.When, count: Format.HowMany };

/** The SDK's question and the kit's own for `kind` over `n` curves, the way the program's tests open them. */
async function question(w: World, kind: Kind, n: number) {
  const list = await curves(w, n);
  const operator = (await generateKeyPairSigner()).address;
  const t = now(w.client);
  const values = kind === "when" ? [t + 2n * DAY, t + 4n * DAY] : kind === "count" ? [1n, 3n] : [];
  const answerCount = kind === "race" ? n + 1 : values.length + (kind === "when" ? 2 : 1);
  const marks = kind === "count" ? undefined : list.slice(0, kind === "when" ? 1 : n).map(() => ({ field: 0 }));
  const kit = ask(w, {
    curves: list,
    operators: [operator, ZERO],
    format: kind === "race" ? PotFormat.Race : kind === "when" ? PotFormat.When : PotFormat.HowMany,
    answerCount,
    ...(values.length > 0 ? { values } : {}),
    ...(marks ? { marks } : {}),
  });
  const sdk: R.PotAsk = {
    format: FORMAT[kind],
    answerCount,
    subjects: list.map((account) => ({ source: SubjectSource.DbcGraduation, account, field: 0, direction: 0 })),
    deadlineAt: kit.deadlineAt,
    ...(values.length > 0 ? { values } : {}),
  };
  return { list, operator, kit, sdk };
}

/** `both`, with the curves and the operators of a house demonstration. */
const open = (w: World, q: Awaited<ReturnType<typeof question>>, path: "house" | "paid", operators: Address[]) =>
  both(w, q.sdk, path, { curves: q.list, operators, kit: { ...q.kit, operators } });

describe("the house demonstrations on curves", () => {
  for (const [kind, n, name] of [
    ["race", 2, "87, which of two curves graduates first"],
    ["when", 1, "91, on which day a curve graduates"],
    ["count", 4, "95, how many of four curves graduate"],
  ] as const) {
    test(`question ${name}: the house opens it with an operator, and the SDK says what the program says`, async () => {
      const w = await potWorld({ formats: FORMATS });
      const q = await question(w, kind, n);
      const named = [q.operator, ZERO] as Address[];
      // Refusals first (they leave the world as it was): a paid opening, no operator, a curve that graduated already.
      expect(await open(w, q, "paid", named)).toEqual({ sdk: "SourceNotPublic", program: "SourceNotPublic" });
      expect(await open(w, q, "house", [ZERO, ZERO] as Address[])).toEqual({
        sdk: "CakeContentInvalid",
        program: "CakeContentInvalid",
      });
      writeCurve(w, q.list[0]!, { stage: 1, stamp: now(w.client) + 600n });
      expect(await open(w, q, "house", named)).toEqual({
        sdk: "AnswerCertainAtBirth",
        program: "AnswerCertainAtBirth",
      });
      writeCurve(w, q.list[0]!, { stage: 0 });
      expect(await open(w, q, "house", named)).toEqual({ sdk: "accepted", program: "accepted" });
      expect(await open(w, q, "house", named)).toEqual({ sdk: "DuplicateQuestion", program: "DuplicateQuestion" });
    });
  }
});

describe("the house demonstrations on curves: the result", () => {
  // The SDK's verdict from the Cake's own bytes, read before the program resolves it, is the winners the program stores.
  const walk: [Kind, string, (o: Awaited<ReturnType<typeof opened>>) => Promise<void>][] = [
    [
      "race",
      "87: the earliest curve to graduate wins, the book closing one review window after it",
      async (o) => {
        setTime(o.w.client, o.t + 700n);
        expectOk(await graduate(o, 1, o.t + 600n));
        setTime(o.w.client, book(o.w, o.at).closes);
      },
    ],
    [
      "when",
      "91: the period of the curve's stamp wins",
      async (o) => {
        setTime(o.w.client, o.t + DAY + 600n);
        expectOk(await graduate(o, 0, o.t + DAY));
      },
    ],
    [
      "count",
      "95: the count of curves graduated falls in its range once the grace has passed",
      async (o) => {
        setTime(o.w.client, o.t + 3_600n);
        expectOk(await graduate(o, 1, o.t + 600n));
        setTime(o.w.client, o.deadline + 86_400n + 1n);
      },
    ],
  ];
  for (const [kind, name, act] of walk)
    test(`question ${name}`, async () => {
      const o = await opened(kind);
      expectOk(o.at.sent);
      await act(o);
      const clock = o.w.client.svm.getClock();
      const time = { unixTimestamp: clock.unixTimestamp, slot: clock.slot, epoch: clock.epoch };
      const verdict = R.newFormatVerdict(R.viewCake(raw(o.w, o.at.cake)!), time);
      expectOk(await send(o.w, [cakeResolveIx(o.at.cake, o.at.pot)]));
      expect(verdict).toEqual({ kind: "Winners", mask: readCake(o.w, o.at.cake).winners });
    });
});
