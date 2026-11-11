/**
 * Purpose: no drafting tag on screen (Sprint 36 lane s36f1; the pre-beta pass's F5, decision coverage D-152): every
 *          copy module of the site (`app/**\/copy*.ts`) is parsed with the TypeScript compiler, and no string or
 *          template literal, the text a page shows, holds "[AC". The tag lives in the comments, which say that the
 *          wording waits for the lawyer. Filter: `bun test tests/site -t "no drafting tag"`.
 * Version: 0.1.0
 * Sprint:  36 (pre-beta verification), fix lane s36f1
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import ts from "typescript";

import { FLAGS, SEEDED, SPONSOR } from "../../app/features/campaign-page/copy-v5";

const COPY = [...new Bun.Glob("app/**/copy*.ts").scanSync(".")].filter((f) => !f.includes("node_modules")).sort();

/** Every string and template literal's text in `file`: what the module can put on a page. */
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

describe("no drafting tag on screen", () => {
  test("no copy module's shown text holds [AC", () => {
    expect(COPY.length).toBeGreaterThan(20);
    expect(COPY).toContain("app/features/campaign-page/copy-v5.ts");
    const tagged = COPY.flatMap((f) =>
      literals(f)
        .filter((t) => t.includes("[AC"))
        .map((t) => `${f}: ${t}`),
    );
    expect(tagged).toEqual([]);
  });

  test("the three notices of the pass read without it, and their comments still say the lawyer waits", () => {
    for (const text of [SPONSOR.publicNotice, FLAGS.notice, SEEDED.text(1_000_000_000n, 0n)])
      expect(text).not.toContain("[AC");
    const source = readFileSync("app/features/campaign-page/copy-v5.ts", "utf8");
    expect(source.match(/\[AC\] The wording waits for the\s+(?:\*\s+)?lawyer\./g)?.length).toBe(3);
  });
});
