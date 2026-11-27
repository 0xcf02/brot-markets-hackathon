/**
 * Purpose: the sign-in's limits without a server: the rate limiter (ten a minute per client, sixty in all, a client's
 *          refusals never spending the global window, a window that turns), the client read from Cloudflare's
 *          `cf-connecting-ip` only (IPv6 by its /64, an IPv4-mapped address as its IPv4, `x-forwarded-for` ignored), the
 *          body's ceiling (a declared length over it or not a number, and a chunked body cut while read), and the
 *          browser's words for a rate limit's wait. The routes themselves: auth-handlers.test.ts.
 * Version: 0.1.0
 * Sprint:  security hardening, 2026-11-17
 */
import { describe, expect, test } from "bun:test";

import { signInFailure } from "../copy";
import { cappedJson, SIGN_IN_BODY_MAX } from "./body";
import { clientOf, clientOfAddress } from "./client-ip";
import { createLimiter, SIGN_IN_RULE } from "./rate-limit";

const T = 1_800_000_000_000;

describe("the sign-in's rate limit", () => {
  test("ten a minute per client; the eleventh waits for the window, another client does not", () => {
    const limit = createLimiter(SIGN_IN_RULE);
    for (let i = 0; i < 10; i++) expect(limit.take("203.0.113.9", T + i)).toEqual({ ok: true });
    expect(limit.take("203.0.113.9", T + 10_000)).toEqual({ ok: false, retryAfterSeconds: 50 });
    expect(limit.take("198.51.100.7", T + 10_000)).toEqual({ ok: true });
    expect(limit.take("203.0.113.9", T + 60_000)).toEqual({ ok: true });
  });

  test("sixty in all per minute, whoever sends them; a request without a client meets that limit alone", () => {
    const limit = createLimiter(SIGN_IN_RULE);
    for (let i = 0; i < 59; i++) expect(limit.take(`10.0.${i >> 8}.${i & 255}`, T).ok).toBe(true);
    expect(limit.take(null, T).ok).toBe(true);
    expect(limit.take("10.1.0.1", T + 1_000)).toEqual({ ok: false, retryAfterSeconds: 59 });
    expect(limit.take(null, T + 1_000).ok).toBe(false);
    expect(limit.take(null, T + 60_000).ok).toBe(true);
  });

  test("one client's refused requests never spend the global window, so it cannot lock the team out", () => {
    const limit = createLimiter(SIGN_IN_RULE);
    for (let i = 0; i < 500; i++) limit.take("203.0.113.9", T + i);
    for (let i = 0; i < 50; i++) expect(limit.take(`192.0.2.${i}`, T + 1_000).ok).toBe(true);
    expect(limit.take(null, T + 1_000).ok).toBe(false);
  });
});

describe("the client of a request", () => {
  const req = (headers: Record<string, string>) =>
    new Request("https://v5.brot.markets/admin/auth/challenge", { headers });
  test("Cloudflare's cf-connecting-ip only: IPv4 as is, IPv6 by its /64, an IPv4-mapped address as its IPv4", () => {
    expect(clientOf(req({ "cf-connecting-ip": "203.0.113.9" }))).toBe("203.0.113.9");
    expect(clientOf(req({ "cf-connecting-ip": "2001:db8:aa:bb:1:2:3:4" }))).toBe("2001:db8:aa:bb::/64");
    expect(clientOfAddress("2001:DB8:aa:bb::ffff")).toBe("2001:db8:aa:bb::/64");
    expect(clientOfAddress("[2001:db8::1%eth0]")).toBe("2001:db8:0:0::/64");
    expect(clientOfAddress("::ffff:198.51.100.7")).toBe("198.51.100.7");
  });
  test("no header, or one that is not an address, is no client; x-forwarded-for is never read", () => {
    expect(clientOf(req({ "x-forwarded-for": "203.0.113.9", "x-real-ip": "203.0.113.9" }))).toBeNull();
    for (const junk of ["", "nope", "999.1.1.1", "1.2.3", "1::2::3", "1:2:3:4:5:6:7:8:9", "203.0.113.9, 10.0.0.1"])
      expect(clientOfAddress(junk)).toBeNull();
  });
});

describe("the sign-in's body ceiling", () => {
  // A streamed body needs `duplex`, which lib.dom's RequestInit does not name yet.
  const HALF = { duplex: "half" } as RequestInit;
  const post = (body: BodyInit, headers: Record<string, string> = {}) =>
    new Request("https://v5.brot.markets/admin/auth/session", { method: "POST", headers, body, ...HALF });

  test("a small JSON body is read; one that is not JSON reads as null", async () => {
    expect(await cappedJson(post(JSON.stringify({ wallet: "abc" })))).toEqual({ ok: true, value: { wallet: "abc" } });
    expect(await cappedJson(post("not json"))).toEqual({ ok: true, value: null });
    expect(await cappedJson(post("x".repeat(SIGN_IN_BODY_MAX)))).toEqual({ ok: true, value: null });
  });

  test("a declared length over the ceiling, or one that is not a number, is refused before a byte is read", async () => {
    let pulled = 0;
    const endless = () =>
      new ReadableStream<Uint8Array>({
        pull: (c) => {
          pulled += 1;
          c.enqueue(new Uint8Array(1_024));
        },
      });
    const declared = (length: string) =>
      new Request("https://v5.brot.markets/admin/auth/session", {
        method: "POST",
        headers: { "content-length": length },
        body: endless(),
        ...HALF,
      });
    expect(await cappedJson(declared(String(26 * 1_024 * 1_024)))).toEqual({ ok: false });
    expect(await cappedJson(declared("1e9"))).toEqual({ ok: false });
    expect(pulled).toBeLessThanOrEqual(2); // what the stream queues by itself on creation, never read
  });

  test("a chunked body is cut the moment it passes the ceiling, never read to its end", async () => {
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull: (c) => {
        sent += 1_024;
        c.enqueue(new Uint8Array(1_024).fill(32));
      },
    });
    expect(await cappedJson(post(stream))).toEqual({ ok: false });
    expect(sent).toBeLessThanOrEqual(SIGN_IN_BODY_MAX + 3 * 1_024);
  });
});

test("the browser says a rate limit's wait in words, and every other refusal as before", () => {
  expect(signInFailure("rate_limited", "42")).toContain("Wait 42 seconds");
  expect(signInFailure("rate_limited", "1")).toContain("Wait 1 second ");
  expect(signInFailure("rate_limited", null)).toContain("Wait a minute");
  expect(signInFailure("rate_limited", "<script>")).toContain("Wait a minute");
  expect(signInFailure("not_on_team", null)).toContain("not on the team's list");
  expect(signInFailure("something_new", null)).toBe("The sign-in failed. Try again.");
});
