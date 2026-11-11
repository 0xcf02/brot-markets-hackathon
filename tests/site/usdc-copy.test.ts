/**
 * Purpose: the USDC screens' words in the brand's voice (2026-11-11 copy pass; docs/product/BRAND.md §3): short
 *          sentences, one fact each, and none of the machinery a baker never meets ("no price read", a "token account",
 *          a "token tail", an "escrow", a "mint", "units"); the credit opening's note and the faucet's line exist; the
 *          header's tag says the currency. The vocabulary rule (USDC only as a campaign's currency) is
 *          copy-vocabulary.test.ts's.
 *          Filter: `bun test tests/ -t "USDC words in the brand's voice"`.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (USDC on devnet, 2026-11-11)
 */
import { describe, expect, test } from "bun:test";

import * as COPY from "../../app/features/usdc/copy-usdc";

/** Every on-screen string of the USDC copy, each function called with sample values. */
function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (typeof value === "function") return strings((value as (...a: string[]) => unknown)("12.5", "3"));
  if (value && typeof value === "object") return Object.values(value).flatMap(strings);
  return [];
}

const ALL = strings(COPY);
const MACHINERY = /price read|token account|token tail|escrow|\bmint\b|\bunits?\b/i;

describe("USDC words in the brand's voice", () => {
  test("no machinery on screen", () => {
    expect(ALL.length).toBeGreaterThan(40);
    expect(ALL.filter((s) => MACHINERY.test(s))).toEqual([]);
  });

  test("short sentences: none over 24 words", () => {
    const long = ALL.flatMap((s) => s.split(/(?<=[.!?])\s+/)).filter((s) => s.split(/\s+/).length > 24);
    expect(long).toEqual([]);
  });

  test("the credit's note, the faucet's line and the header's tag", () => {
    expect(COPY.CURRENCY.usdcCreditNote).toContain("The credit pays the opening.");
    expect(COPY.USDC_FAUCET.link).toBe("Get devnet USDC");
    expect(COPY.CURRENCY.tag).toBe("Pot in USDC");
  });
});
