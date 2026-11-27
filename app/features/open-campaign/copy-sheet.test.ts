/**
 * Purpose: an opening that fails never shows an empty message: a USDC account that cannot pay says what the opening
 *          takes and what the account holds, a wallet with no USDC says so, and a failure the sheet has no line for
 *          still says the campaign did not open (2026-11-23: a US$5 opening with no USDC showed a blank red box).
 * Version: 0.0.1
 * Sprint:  outside the roadmap (2026-11-23): devnet prices a tester can pay
 */
import { describe, expect, test } from "bun:test";

import { failure, shortUsdc, type FailureKey } from "../entry/failures";
import { FAIL, failText } from "./copy-sheet";

describe("failText", () => {
  test("too little USDC names what the opening takes and what the account holds", () => {
    const text = failText(shortUsdc({ problem: "NotEnoughUnits", need: 5_000_000n, have: 1_250_000n }));
    expect(text).toBe("This opening takes 5 USDC. Your USDC account holds 1.25 USDC. Nothing was sent.");
  });

  test("a wallet with no USDC account says so, with the amount", () => {
    const text = failText(shortUsdc({ problem: "NoTokenAccount", need: 5_000_000n, have: 0n }));
    expect(text).toBe("This opening takes 5 USDC. This wallet has no USDC account yet. Nothing was sent.");
  });

  test("a problem with no line of its own still names the amount", () => {
    expect(failText(shortUsdc({ problem: "Other", need: 25_000_000n, have: 0n }))).toContain("25 USDC");
  });

  test("the plain USDC failure has a title and a text", () => {
    expect(FAIL.notEnoughUsdc?.title).toBe("Not enough USDC");
    expect(failText(failure("notEnoughUsdc")).length).toBeGreaterThan(0);
  });

  test("no failure key yields an empty message", () => {
    const keys: FailureKey[] = ["entriesClosed", "paused", "belowMinimum", "entryChanged", "notEnoughSol", "notLanded"];
    for (const key of keys) expect(failText(failure(key)).trim().length).toBeGreaterThan(0);
  });
});
