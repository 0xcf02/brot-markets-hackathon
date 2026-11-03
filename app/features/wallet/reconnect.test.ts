/**
 * Purpose: the remembered wallet is restored after a page load, never the anonymous campaign wallet, and never once
 *          the person has picked a wallet in the picker (the picker connects it and shows its error).
 * Version: 0.1.0
 * Sprint:  outside the roadmap (Ronaldo, 2026-11-03)
 */
import { describe, expect, test } from "bun:test";
import { reconnectPolicy } from "./reconnect";

const ANON = "Brot anonymous wallet";

describe("reconnecting the remembered wallet", () => {
  test("restores a remembered wallet after a page load", async () => {
    const policy = reconnectPolicy([ANON]);
    expect(await policy.shouldReconnect({ name: "Phantom" as never })).toBe(true);
    expect(await policy.shouldReconnect({ name: "Solflare" as never })).toBe(true);
  });

  test("never restores the anonymous campaign wallet", async () => {
    expect(await reconnectPolicy([ANON]).shouldReconnect({ name: ANON as never })).toBe(false);
  });

  test("leaves connecting to the picker once the person picks a wallet", async () => {
    const policy = reconnectPolicy([ANON]);
    policy.notePick();
    expect(await policy.shouldReconnect({ name: "Phantom" as never })).toBe(false);
  });

  test("each page load starts a new policy", async () => {
    reconnectPolicy([ANON]).notePick();
    expect(await reconnectPolicy([ANON]).shouldReconnect({ name: "Phantom" as never })).toBe(true);
  });
});
