/**
 * Purpose: the "Connect a wallet" list steps aside while a wallet connects, so the wallet's own prompt (the Mobile
 *          Wallet Adapter's "Continue to Allow") is never behind the browser's modal dialog; it comes back when the
 *          connection fails and stays closed once connected.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (Ronaldo, 2026-11-09)
 */
import { describe, expect, test } from "bun:test";
import { pickerShown } from "./picker-shown";

describe("the wallet list on screen", () => {
  test("open, with no wallet connected or connecting", () => {
    expect(pickerShown({ open: true, connected: false, connecting: false })).toBe(true);
  });

  test("steps aside while a wallet connects, so the wallet's prompt is on top and can be tapped", () => {
    expect(pickerShown({ open: true, connected: false, connecting: true })).toBe(false);
  });

  test("comes back when the connection fails: still open, no longer connecting", () => {
    const steps = [
      { open: true, connected: false, connecting: false },
      { open: true, connected: false, connecting: true },
      { open: true, connected: false, connecting: false },
    ].map(pickerShown);
    expect(steps).toEqual([true, false, true]);
  });

  test("stays closed once connected, and when never opened", () => {
    expect(pickerShown({ open: true, connected: true, connecting: false })).toBe(false);
    expect(pickerShown({ open: false, connected: false, connecting: false })).toBe(false);
  });
});
