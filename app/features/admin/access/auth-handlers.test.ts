/**
 * Purpose: the sign-in's two POSTs without a server (auth-handlers.ts): a team wallet still signs in from the site's
 *          page; an address over its limit gets 429 with Retry-After while another address still signs in; without
 *          Cloudflare's header only the global limit applies; the limit answers before the body is read; a body over
 *          the ceiling is 413, declared or chunked; another origin is still 403. And the Proxy's matcher, compiled by
 *          Next itself: every panel page is still gated, while the sign-in's routes are left out, so Next never buffers
 *          their bodies.
 * Version: 0.1.0
 * Sprint:  security hardening, 2026-11-17
 */
import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { generateKeyPairSync, sign } from "node:crypto";
import { getBase58Decoder } from "@solana/kit";

import { config } from "../../../proxy";
import { handleChallenge, handleSession, type SignInDeps } from "./auth-handlers";
import { createLimiter, SIGN_IN_RULE } from "./rate-limit";
import type { AdminSettings } from "./settings";

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const WALLET = getBase58Decoder().decode(Buffer.from(publicKey.export({ format: "jwk" }).x ?? "", "base64url"));
const ORIGIN = "https://v5.brot.markets";
const S: AdminSettings = {
  ...{ secret: "s".repeat(48), origin: ORIGIN, secure: true, basePath: "", chain: "devnet", roles: new Map() },
  ...{ indexer: null, bot: null, ledger: null, brioche: null, pretzel: null, vitrine: null },
};
const NOW = 1_800_000_000_000;

const deps = (over: Partial<SignInDeps> = {}): SignInDeps => ({
  settings: () => S,
  limiter: createLimiter(SIGN_IN_RULE),
  now: () => NOW,
  list: [WALLET],
  ...over,
});
const post = (path: string, body: BodyInit, headers: Record<string, string> = {}) =>
  new Request(`${ORIGIN}/admin/auth/${path}`, {
    method: "POST",
    headers: { origin: ORIGIN, "content-type": "application/json", ...headers },
    body,
    ...({ duplex: "half" } as RequestInit), // a streamed body needs it; lib.dom's RequestInit does not name it yet
  });
const cookieOf = (response: Response, name: string) =>
  /^[^=]+=([^;]*)/.exec(response.headers.getSetCookie().find((c) => c.startsWith(`${name}=`)) ?? "")?.[1];

describe("the sign-in's POSTs", () => {
  test("a team wallet still signs in: a challenge, its signature, a session", async () => {
    const d = deps();
    const asked = await handleChallenge(post("challenge", JSON.stringify({ wallet: WALLET })), d);
    expect(asked.status).toBe(200);
    const { message } = (await asked.json()) as { message: string };
    const token = cookieOf(asked, "__Secure-brot-admin-challenge");
    expect(token).toBeTruthy();
    const signature = sign(null, new TextEncoder().encode(message), privateKey).toString("base64");
    const done = await handleSession(post("session", JSON.stringify({ signature })), {
      ...d,
      challenge: async (name) => (name === "__Secure-brot-admin-challenge" ? token : undefined),
    });
    expect(done.status).toBe(200);
    expect(await done.json()).toMatchObject({ wallet: WALLET });
    expect(cookieOf(done, "__Secure-brot-admin")).toBeTruthy();
  });

  test("an address over its limit gets 429 with Retry-After; another address still gets its challenge", async () => {
    const d = deps();
    const from = (ip: string) => post("challenge", JSON.stringify({ wallet: WALLET }), { "cf-connecting-ip": ip });
    for (let i = 0; i < SIGN_IN_RULE.perClient; i++)
      expect((await handleChallenge(from("203.0.113.9"), d)).status).toBe(200);
    const refused = await handleChallenge(from("203.0.113.9"), d);
    expect(refused.status).toBe(429);
    expect(refused.headers.get("retry-after")).toBe("60");
    expect(refused.headers.get("cache-control")).toBe("no-store");
    expect(await refused.json()).toMatchObject({ error: { code: "rate_limited" } });
    expect((await handleChallenge(from("198.51.100.7"), d)).status).toBe(200);
  });

  test("without Cloudflare's header only the global limit applies, on the session's POST too", async () => {
    const d = { ...deps(), challenge: async () => undefined };
    for (let i = 0; i < SIGN_IN_RULE.global; i++)
      expect((await handleSession(post("session", JSON.stringify({ signature: "x" })), d)).status).toBe(401);
    expect((await handleSession(post("session", "{}"), d)).status).toBe(429);
  });

  test("the limit answers before the body is read; a body over 4 KB is 413, declared or chunked", async () => {
    const d = deps({ limiter: createLimiter({ ...SIGN_IN_RULE, perClient: 0 }) });
    const untouchable = new ReadableStream({
      pull: () => {
        throw new Error("read");
      },
    });
    expect(
      (await handleChallenge(post("challenge", untouchable, { "cf-connecting-ip": "203.0.113.9" }), d)).status,
    ).toBe(429);
    const big = JSON.stringify({ wallet: WALLET, pad: "x".repeat(8_192) });
    const declared = await handleChallenge(post("challenge", big, { "content-length": String(big.length) }), deps());
    expect(declared.status).toBe(413);
    expect(await declared.json()).toMatchObject({ error: { code: "body_too_large" } });
    let sent = 0;
    const chunked = new ReadableStream<Uint8Array>({
      pull: (c) => {
        sent += 1_024;
        c.enqueue(new Uint8Array(1_024).fill(32));
      },
    });
    expect((await handleChallenge(post("challenge", chunked), deps())).status).toBe(413);
    expect(sent).toBeLessThan(16 * 1_024);
  });

  test("another origin is still refused, and the panel off still says so", async () => {
    const other = post("challenge", JSON.stringify({ wallet: WALLET }), { origin: "https://evil.example" });
    expect((await handleChallenge(other, deps())).status).toBe(403);
    const off = await handleChallenge(post("challenge", "{}"), deps({ settings: () => null }));
    expect(off.status).toBe(503);
  });
});

/** The matcher as Next compiles it for a build, in a process of its own: Next's build modules loaded in this one leave
 *  its request storage unset for the other test files of the run (their `after()` then throws). */
function compiled(basePath: string): RegExp[] {
  const next = `${import.meta.dir}/../../../node_modules/next/dist/build/analysis/get-page-static-info.js`;
  const code = `const { getMiddlewareMatchers } = require(${JSON.stringify(next)});
    const out = getMiddlewareMatchers(${JSON.stringify(config.matcher)}, { basePath: ${JSON.stringify(basePath)} });
    console.log(JSON.stringify(out.map((m) => m.regexp)));`;
  const run = spawnSync(process.execPath, ["-e", code], { encoding: "utf8" });
  return (JSON.parse(run.stdout) as string[]).map((source) => new RegExp(source));
}

test("the Proxy still gates every panel page and leaves the sign-in's routes out of its matcher", () => {
  for (const basePath of ["", "/dev0x"]) {
    const matchers = compiled(basePath);
    expect(matchers).toHaveLength(2);
    const gated = (path: string) => matchers.some((re) => re.test(`${basePath}${path}`));
    for (const path of ["/admin", "/admin/sign-in", "/admin/ops", "/admin/brioche/api/files", "/admin/auth"])
      expect(`${path}: ${gated(path)}`).toBe(`${path}: true`);
    for (const path of ["/admin/auth/challenge", "/admin/auth/session", "/record", "/"])
      expect(`${path}: ${gated(path)}`).toBe(`${path}: false`);
  }
});
