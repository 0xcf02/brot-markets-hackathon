/**
 * Purpose: the money screens say what the v5 keeper does (Sprint 36 lane s36f1; Ronaldo's decision D3 of 2026-11-01,
 *          `KEEPER_SETTLE=on` from day one; the pre-beta pass's F3): no copy module's shown text says payouts are "not
 *          automatic yet" or "not sent automatically", and the lock notice, the review rule, the entry's done line, the
 *          home's "Paid to your wallet" card, the fee page's refund line, the how-it-works payout step and the creation
 *          box's returns say that Brot's service sends them after the review window, that anyone can send them too, and
 *          that no time is promised (flows §5.13). Filter: `bun test tests/site -t "the keeper settles"`.
 * Version: 0.1.0
 * Sprint:  36 (pre-beta verification), fix lane s36f1
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import ts from "typescript";

import { STATES } from "../../app/features/campaign-page/copy-states";
import { DONE, LOCK_LINES, LOCK_NOTICE } from "../../app/features/entry/copy";
import { FEES } from "../../app/features/fees/copy";
import { PRINCIPLES } from "../../app/features/home/copy";
import { HOW } from "../../app/features/how/copy";
import { RETURNS_DEVNET, RETURNS_DEVNET_TEAM } from "../../app/features/open-campaign/copy-money";

const COPY = [...new Bun.Glob("app/**/copy*.ts").scanSync(".")].filter((f) => !f.includes("node_modules"));
const OLD = /not automatic|not sent automatically|not sent back automatically|nothing pays out|by itself yet/i;

function literals(file: string): string[] {
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.ES2022, true);
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) found.push(node.text);
    else if (ts.isTemplateExpression(node))
      found.push(node.head.text, ...node.templateSpans.map((s) => s.literal.text));
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

describe("the keeper settles: the money screens say so", () => {
  test("no copy module says payouts are not automatic yet", () => {
    expect(COPY.length).toBeGreaterThan(20);
    const old = COPY.flatMap((f) =>
      literals(f)
        .filter((t) => OLD.test(t))
        .map((t) => `${f}: ${t}`),
    );
    expect(old).toEqual([]);
  });

  test("each money screen says Brot's service sends them, anyone can too, and no time is promised", () => {
    const lines = [
      LOCK_NOTICE,
      LOCK_LINES[1].join(" "),
      STATES.reviewRule(21_600),
      DONE.paidOut,
      JSON.stringify(PRINCIPLES.find((p) => p[0] === "wallet")),
      FEES.refunds.join(" "),
      JSON.stringify(HOW),
      RETURNS_DEVNET,
      RETURNS_DEVNET_TEAM,
    ];
    for (const line of lines) {
      expect(line).toContain("Brot's service sends");
      expect(line).toMatch(/anyone can send/);
      expect(line).toMatch(/no time (is )?promised/i);
    }
    expect(LOCK_LINES.map((l) => l.join(" ")).join(" ")).toBe(LOCK_NOTICE);
    // The fix round (red team L7): a payout the wallet cannot hold yet waits for it.
    for (const line of [JSON.stringify(HOW), RETURNS_DEVNET, DONE.paidOut])
      expect(line).toMatch(/cannot hold (it )?yet/);
  });
});
