/**
 * Purpose: question 68's shape and house rules in the SDK (QUESTION-FORMATS-SPEC 1.0.5 sections 6.4 and 7.9; Sprint 50, after lane
 *          qp's fix round), each refusal with the program's error in its order (`shape_stamps.rs`): F4 only, subjects of one
 *          source, three to seven curves and one more answer ("none"), no field, group, direction or feed on a curve, no second
 *          order; the house alone opens it and names an operator key; a curve is told by its address; the builder passes one
 *          curve a subject, read-only, first after the listed slots; and a builder refuses a curve on any other question.
 *          Needs no binary. Filter: `bun test tests/ -t "question 68's shape"`.
 * Version: 0.1.0
 * Sprint:  50 (lane qw, after lane qp's fix round)
 */
import { describe, expect, test } from "bun:test";
import { AccountRole, createNoopSigner, type Address } from "@solana/kit";

import { Direction, Format, SubjectSource } from "@brot/sdk/read";
import type { FormatsSection } from "../../packages/sdk/src/idl/generated/types";
import * as R from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import {
  checkPotShapeStamps,
  isStampsAsk,
  potStampHouseDemo,
} from "../../packages/sdk/src/read/validate/pot-shape-stamps";
import { curvesOf } from "../../packages/sdk/src/tx/builders/pot-question";

const formats = { maxSubjects: 10, maxAnswers: 8 } as FormatsSection;
const ZERO = "11111111111111111111111111111111";
const curve = (n: number) => R.PROGRAM_ID.slice(0, 40) + String(n).padStart(4, "1");
const ask = (n: number, over: Partial<R.PotAsk> = {}): R.PotAsk => ({
  format: Format.MultipleChoice,
  answerCount: n + 1,
  subjects: Array.from({ length: n }, (_, i) => ({
    source: SubjectSource.DbcGraduation,
    account: curve(i) as Address,
  })),
  deadlineAt: 1_900_000_000n,
  ...over,
});
const refused = (f: () => unknown) => {
  try {
    f();
    return "ok";
  } catch (e) {
    return R.isRefusal(e) ? e.errorName : `threw ${String(e)}`;
  }
};

describe("question 68's shape", () => {
  test("three to seven curves and one more answer, F4, one order, plain subjects; each refusal its own", () => {
    for (const n of [3, 5, 7]) expect(refused(() => checkPotShapeStamps(ask(n), formats))).toBe("ok");
    const bad: [string, R.PotAsk][] = [
      ["two curves", ask(2)],
      ["eight curves", ask(8)],
      ["no last answer", ask(5, { answerCount: 5 })],
      ["two extra answers", ask(5, { answerCount: 7 })],
      ["F5", ask(5, { format: Format.Ranges })],
      ["the order set", ask(5, { orderDesc: true })],
      ["a feed on a curve", { ...ask(5), subjects: ask(5).subjects.map((s) => ({ ...s, feedIndex: 3 })) }],
      ["a group", { ...ask(5), subjects: ask(5).subjects.map((s) => ({ ...s, group: 1 })) }],
      ["a direction", { ...ask(5), subjects: ask(5).subjects.map((s) => ({ ...s, direction: Direction.Below })) }],
    ];
    for (const [name, a] of bad)
      expect([name, refused(() => checkPotShapeStamps(a, formats))]).toEqual([name, "CakeContentInvalid"]);
    // Subjects of two sources are not comparable; the formats section's caps bind.
    const mixed = { ...ask(5), subjects: [...ask(4).subjects, { source: SubjectSource.PythPrice, feedIndex: 0 }] };
    expect(refused(() => checkPotShapeStamps(mixed, formats))).toBe("SubjectsNotComparable");
    expect(refused(() => checkPotShapeStamps(ask(5), { ...formats, maxSubjects: 4 }))).toBe("CakeContentInvalid");
    expect(refused(() => checkPotShapeStamps(ask(5), { ...formats, maxAnswers: 5 }))).toBe("CakeContentInvalid");
    expect([isStampsAsk(ask(5)), isStampsAsk({ ...ask(5), subjects: [{ source: SubjectSource.PythPrice }] })]).toEqual([
      true,
      false,
    ]);
  });

  test("only the house opens it, and it names an operator key", () => {
    const operator = curve(9);
    expect(refused(() => potStampHouseDemo("paid", [operator]))).toBe("SourceNotPublic");
    expect(refused(() => potStampHouseDemo("credit", [operator]))).toBe("SourceNotPublic");
    expect(refused(() => potStampHouseDemo("house", []))).toBe("CakeContentInvalid");
    expect(refused(() => potStampHouseDemo("house", [ZERO, ZERO]))).toBe("CakeContentInvalid");
    expect(refused(() => potStampHouseDemo("house", [ZERO, operator]))).toBe("ok");
  });

  test("the builder passes one curve a subject, read-only, first after the listed slots; any other question passes none", async () => {
    expect(curvesOf(ask(5))).toEqual(ask(5).subjects.map((s) => s.account!));
    expect(curvesOf({ ...ask(3), subjects: [{ source: SubjectSource.PythPrice, feedIndex: 0 }] })).toEqual([]);
    const key = new Uint8Array(32).fill(7);
    const opener = createNoopSigner(curve(8) as Address);
    const ix = await T.buildHousePotOpen({
      opener,
      ask: ask(5),
      questionKey: key,
      expectedParamsVersion: 1,
      operators: [curve(9) as Address],
    });
    const tail = ix.accounts!.slice(-5);
    expect(tail.map((m) => m.address)).toEqual(curvesOf(ask(5)));
    expect(tail.every((m) => m.role === AccountRole.READONLY)).toBe(true);
    // A curve is named by its account; a builder refuses one missing, and a curve on a question that reads none.
    const unnamed = { ...ask(3), subjects: ask(3).subjects.map((s) => ({ source: s.source })) };
    await expect(
      T.buildHousePotOpen({ opener, ask: unnamed, questionKey: key, expectedParamsVersion: 1 }),
    ).rejects.toThrow("names each curve by its account");
    const priced = { ...ask(3), subjects: [{ source: SubjectSource.PythPrice, account: curve(1) as Address }] };
    await expect(
      T.buildHousePotOpen({ opener, ask: priced, questionKey: key, expectedParamsVersion: 1 }),
    ).rejects.toThrow("only a question on DBC curves or on counters passes a subject account");
  });
});
