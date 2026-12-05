/**
 * Purpose: what a baker reads of an R3 question (QUESTION-FORMATS-SPEC 1.0.8 sections 3.2, 8.3 and 14; Sprint 55, Part B, questions 107, 108, 112 and
 *          121): the four rows are hidden YES/NO questions on a kind 19 Cake that carry the manipulable sentence by rule; each one's line says that
 *          Brot counts by a published rule anyone can run again, none calls the count the network's whole burn (a failed transaction and a priority
 *          fee are left out, which the rule files say), and none holds a barred word. Needs no binary.
 * Version: 0.1.0
 * Sprint:  55 (lane qw, Part B)
 */
import { describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";

import { loadRule } from "../../services/ledger-count/src/rule-file";

const QUESTIONS = [107, 108, 112, 121] as const;
const BARRED =
  /\b(market|markets|mercado|mercados|bet|bets|aposta|odds|race|corrida|over\/under|dead heat|long|short|devnet)\b|this week|esta semana/i;
/** The words that would call the count more than it is: everything the network burned, paid or processed. */
const TOO_MUCH = /whole|entire|total burn|all (the )?(network )?fees|every fee|toda a queima|inteira|todas as taxas/i;

describe("the four R3 questions of the catalogue", () => {
  test("each is a hidden class D row on kind 19, a YES/NO of the manipulable kind, three examples in two languages", () => {
    for (const n of QUESTIONS) {
      const row = R.catalogueRow(n)!;
      expect([n, row.status, row.devnetBuildOpens, row.kind, row.reads]).toEqual([
        n,
        "D",
        false,
        R.ReaderKind.CakeAnswer,
        ["R3"],
      ]);
      expect([n, row.manipulable, row.mover]).toEqual([n, true, "anyone-with-money"]);
      expect([n, row.examples.en.length, row.examples.pt.length]).toEqual([n, 3, 3]);
      expect([n, row.template]).toEqual([n, R.FORMAT_TEMPLATES[row.format as "F2" | "F3"]]);
      expect([n, row.why]).toEqual([n, expect.stringContaining("switched off")]);
      // None is offered, whatever the switches say.
      expect(R.rowsOpenOnDevnet((1 << 20) - 1).map((r) => r.n)).not.toContain(n);
    }
    expect([107, 108, 112, 121].map((n) => R.catalogueRow(n)!.format)).toEqual(["F3", "F2", "F2", "F2"]);
    expect([107, 108, 112, 121].map((n) => R.catalogueRow(n)!.unit)).toEqual([
      R.Unit.Lamports,
      R.Unit.Lamports,
      R.Unit.Lamports,
      R.Unit.Count,
    ]);
  });

  test("an example says what is counted: burned base fees of successful transactions, never the whole burn, never a calendar week", () => {
    for (const n of QUESTIONS) {
      const row = R.catalogueRow(n)!;
      for (const text of [...row.examples.en, ...row.examples.pt]) {
        expect([n, text, BARRED.test(text)]).toEqual([n, text, false]);
        expect([n, text, TOO_MUCH.test(text)]).toEqual([n, text, false]);
      }
    }
    const first = (n: number) => R.catalogueRow(n)!.examples.en[0]!;
    expect(first(112)).toContain("successful transactions burn");
    expect(first(107)).toContain("successful transactions");
    expect(first(121)).toContain("successful transactions that are not simple votes");
  });
});

describe("the sentence a baker reads of an R3 count", () => {
  test("one line and one short tip per question, in both languages; the line says a published rule anyone can run again", () => {
    expect(Object.keys(R.LEDGER_SENTENCES).map(Number)).toEqual([...QUESTIONS]);
    for (const n of QUESTIONS) {
      const { line, tip } = R.ledgerSentence(n)!;
      expect(line.en).toContain("by a published rule anyone can run again");
      expect(line.pt).toContain("por uma regra publicada que qualquer pessoa pode rodar de novo");
      expect(line.en.startsWith("Brot counts")).toBe(true);
      expect(line.pt.startsWith("A Brot conta")).toBe(true);
      for (const text of [line.en, line.pt, tip.en, tip.pt]) {
        expect([n, text, BARRED.test(text)]).toEqual([n, text, false]);
        expect([n, text, TOO_MUCH.test(text)]).toEqual([n, text, false]);
        expect([n, text.length > 20 && text.length < 160]).toEqual([n, true]);
      }
      // The tip says what is left out where the rule leaves something out of its count.
      if (n === 112)
        expect([tip.en, tip.pt]).toEqual([
          expect.stringContaining("failed ones and priority fees are left out"),
          expect.stringContaining("taxas de prioridade ficam de fora"),
        ]);
    }
    // 107 and 108: the rule skips the programs of a published list and credits every other, built in or not; "not built in" is not its rule.
    for (const n of [107, 108]) {
      const { tip } = R.ledgerSentence(n)!;
      expect(tip.en).toContain("the first program it calls that is not on a published list");
      expect(tip.pt).toContain("numa lista publicada");
      expect(`${tip.en} ${tip.pt}`).not.toMatch(/built in|nativo/);
    }
    const rule = loadRule("burned_fees_by_program");
    expect(rule.statement.join(" ")).toContain("Any other program, built-in or not, is a program like any other");
    expect(rule.excluded_programs).toHaveLength(R.LEDGER_EXCLUDED_PROGRAMS.length);
    expect(R.ledgerSentence(104)).toBeNull();
  });

  test("the rule slot names the question's sentence, and every word is true to the rule files", () => {
    expect([0, 1, 2, 3].map((slot) => R.ledgerSentenceOfRule(slot)?.line.en)).toEqual(
      [112, 107, 108, 121].map((n) => R.ledgerSentence(n)!.line.en),
    );
    expect(R.ledgerSentenceOfRule(4)).toBeNull();
    // What the rules count, from their own statements: successful transactions only; a priority fee is never read; a simple vote is left out of `transactions`.
    for (const name of R.LEDGER_RULE_NAMES) expect(loadRule(name).transactions).toBe("successful only");
    expect(loadRule("burned_fees").statement.join(" ")).toContain("Priority fees");
    expect(loadRule("transactions").scope).toBe("non_vote");
    expect(loadRule("burned_fees_by_program").scope).toBe("first_program");
    expect(loadRule("burned_fees_lead").total).toBe("lead");
  });
});
