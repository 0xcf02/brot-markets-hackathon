/**
 * Purpose: the public words of the wallet's review that Sprint 53's fix round changed, held by a test (coordinator L8, red team L9 and L10, differential
 *          L8): no sentence of the summary names a "race" (the brand's barred word: the question's own name is "which gets there first"), and
 *          `cake_resolve`'s claim sentence says what the pair pass does (the program's first pass tries the claim BESIDE its own middle radius, the
 *          claim only when it is one of the grid's distances, strictly inside what is still possible and not that middle one, and either one that
 *          confirms is the pot's). Needs no binary.
 *          Filter: `bun test tests/ -t "the wallet's review words"`.
 * Version: 0.1.0
 * Sprint:  53 (lane qw, the fix round)
 */
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";

import { generateKeyPairSigner, type Instruction } from "@solana/kit";

import * as R from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import { potSlots } from "./pot-pairs";

const TX = new URL("../../packages/sdk/src/tx/", import.meta.url);
const one = (ix: Instruction, ctx: NonNullable<T.SummaryOptions["context"]> = {}) =>
  T.summarizeInstructions([ix], { context: { cluster: "devnet", ...ctx } }).items[0]!;

describe("the wallet's review words", () => {
  test("no summary file writes the word race in a sentence (identifiers and interpolations aside)", () => {
    const hits: string[] = [];
    for (const file of readdirSync(TX).filter((f) => f.startsWith("summary") && f.endsWith(".ts"))) {
      readFileSync(new URL(file, TX), "utf8")
        .split("\n")
        .forEach((line, i) => {
          const code = line.trim();
          if (
            code.startsWith("//") ||
            code.startsWith("*") ||
            code.startsWith("/*") ||
            /^(import|export) /.test(code) ||
            !/["'`]/.test(code)
          )
            return;
          if (
            /\brace\b/i.test(
              code.replace(/\$\{[^}]*\}/g, "").replace(/\b\w+\.Race\b|\b[a-z]\w*Race\w*\b|\brace[A-Z]\w*\b/g, ""),
            )
          )
            hits.push(`${file}:${i + 1}: ${code.slice(0, 120)}`);
        });
    }
    expect(hits).toEqual([]);
  });

  test("cake_resolve's claim sentence says what the pair pass does", async () => {
    const who = await generateKeyPairSigner();
    const at = await potSlots(who.address, 0);
    const claim = await T.buildCakeResolve({ owner: at.pot, pot: true, radius: 777n });
    const cakes = new Map([[at.cake, { format: R.Format.Guess } as never]]);
    const said = one(claim, { cakes }).text;
    expect(said).toContain("it claims the radius 777");
    expect(said).toContain(
      "a first pass that tries this radius beside its own (the middle of the distances still possible)",
    );
    expect(said).toContain("lies strictly inside what is still possible and is not that middle one");
    expect(said).toContain("either radius that confirms is the pot's");
    // The old sentence promised the claim was checked and replaced by the program's own radius "when it cannot be the right one".
    expect(said).not.toContain("tries its own radius instead");
  });

  test("the recount's sentence says the claim is not tried when it is the middle one", async () => {
    const who = await generateKeyPairSigner();
    const at = await potSlots(who.address, 0);
    const ix = await T.buildPotGuessRecount({ pot: at.pot, radius: 5n });
    const said = one(ix, {
      pots: new Map([[at.pot, { answerCount: 0, guessState: 2, status: R.Status.InReview } as never]]),
    });
    expect(said.trusted).toBe(true);
    expect(said.text).toContain("lies strictly inside what is still possible and is not that middle one");
  });
});
