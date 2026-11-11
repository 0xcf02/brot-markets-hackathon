/**
 * Purpose: the site's copy modules (`app/**\/copy*.ts`) and the text each can put on a page, every string and template
 *          literal read with the TypeScript compiler, for the tests that scan all the copy for an old rule (Sprint 36
 *          lane s36f1's fix round).
 * Version: 0.1.0
 * Sprint:  36 (pre-beta verification), fix lane s36f1
 */
import { readFileSync } from "node:fs";
import ts from "typescript";

/** Every copy module under app/, sorted. */
export const COPY_MODULES = [...new Bun.Glob("app/**/copy*.ts").scanSync(".")]
  .filter((f) => !f.includes("node_modules"))
  .sort();

/** Every string and template literal's text in `file`. */
export function literals(file: string): string[] {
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

/** `file: text` for each literal of every copy module that matches `rule`. */
export const matching = (rule: RegExp) =>
  COPY_MODULES.flatMap((f) =>
    literals(f)
      .filter((t) => rule.test(t))
      .map((t) => `${f}: ${t}`),
  );
