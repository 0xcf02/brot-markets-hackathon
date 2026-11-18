/**
 * Purpose: the "Connect a wallet" list steps aside while a wallet connects, so the wallet's own prompt (the Mobile
 *          Wallet Adapter's "Continue to Allow") is never behind the browser's modal dialog; it comes back when the
 *          connection fails and stays closed once connected.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (Ronaldo, 2026-11-09)
 */
import { describe, expect, test } from "bun:test";
import { pickerOpenAfter, pickerShown } from "./picker-shown";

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

  test("a connection closes the list for good: Disconnect does not bring it back by itself (bug #10)", () => {
    // Pick a wallet (connecting), it connects, then the menu's Disconnect.
    const states = [
      { connected: false, connecting: true },
      { connected: true, connecting: false },
      { connected: false, connecting: false },
    ];
    let open = true;
    const shown = states.map((s) => {
      open = pickerOpenAfter({ open, connected: s.connected });
      return pickerShown({ open, ...s });
    });
    expect(shown).toEqual([false, false, false]);
    // Before the fix the flag stayed true, and the last state showed the list over the page.
    expect(pickerShown({ open: true, ...states[2] })).toBe(true);
  });

  test("a failed connection keeps it open, so the reason shows", () => {
    expect(pickerOpenAfter({ open: true, connected: false })).toBe(true);
    expect(pickerOpenAfter({ open: false, connected: false })).toBe(false);
  });
});
