/**
 * Purpose: the admin panel's server settings and cookies: off without a secret of 32 characters or a fixed https origin
 *          (http only on localhost), secrets from credential files, the indexer only on loopback with its token; the
 *          cookies HttpOnly, Secure over https and scoped to the panel, the session Lax and the challenge Strict; a
 *          state change only from the site's own origin. And each wallet's role: "address=Role" pairs, a bad one turning
 *          the panel off with its position named, never its text. The Discord bot's private API under the indexer's
 *          rule.
 * Version: 0.1.2
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
import { describe, expect, test } from "bun:test";

import { cookieNames, cookieOptions, fromOwnOrigin } from "./session";
import { parseRoles, ROLE_MAX } from "./roles";
import { parseAdminSettings, type AdminSettings } from "./settings";

const SECRET = "s".repeat(48);
const S: AdminSettings = {
  secret: SECRET,
  origin: "https://brot.markets",
  secure: true,
  basePath: "/dev0x",
  chain: "devnet",
  indexer: null,
  bot: null,
  ledger: null,
  brioche: null,
  pretzel: null,
  vitrine: null,
  roles: new Map(),
};

describe("the settings and the cookies", () => {
  const env = { ADMIN_SESSION_SECRET: SECRET, ADMIN_ORIGIN: "https://brot.markets", NEXT_PUBLIC_BASE_PATH: "/dev0x" };
  test("off without a secret or a fixed https origin; the indexer only on loopback with a token", () => {
    expect(parseAdminSettings(env)).toMatchObject({ origin: "https://brot.markets", secure: true, indexer: null });
    expect(parseAdminSettings({ ...env, ADMIN_SESSION_SECRET: "short" })).toEqual({
      off: expect.stringContaining("32"),
    });
    expect(parseAdminSettings({ ...env, ADMIN_ORIGIN: "http://brot.markets" })).toHaveProperty("off");
    expect(parseAdminSettings({ ...env, ADMIN_ORIGIN: "http://localhost:3000" })).toMatchObject({ secure: false });
    const indexed = { ...env, ADMIN_INDEXER_URL: "http://127.0.0.1:4201/", ADMIN_INDEXER_TOKEN_FILE: "/cred/t" };
    expect(parseAdminSettings(indexed, () => `${"t".repeat(40)}\n`)).toMatchObject({
      indexer: { url: "http://127.0.0.1:4201", token: "t".repeat(40) },
    });
    expect(parseAdminSettings({ ...indexed, ADMIN_INDEXER_URL: "http://10.0.0.2:4201" }, () => "t".repeat(40))).toEqual(
      {
        off: "ADMIN_INDEXER_URL must be an http URL on loopback",
      },
    );
    const secretFile = parseAdminSettings(
      { ...env, ADMIN_SESSION_SECRET: "", ADMIN_SESSION_SECRET_FILE: "/f" },
      () => SECRET,
    );
    expect(secretFile).toMatchObject({ secret: SECRET });
  });

  test("the bot's private API as the indexer's: http on loopback, a token of 32 characters, read from a file", () => {
    const TOKEN = "b".repeat(40);
    expect(parseAdminSettings(env)).toMatchObject({ bot: null });
    const bot = { ...env, ADMIN_BOT_URL: "http://127.0.0.1:4250/", ADMIN_BOT_TOKEN_FILE: "/cred/bot" };
    let asked = "";
    const read = (path: string) => ((asked = path), `${TOKEN}\n`);
    expect(parseAdminSettings(bot, read)).toMatchObject({ bot: { url: "http://127.0.0.1:4250", token: TOKEN } });
    expect(asked).toBe("/cred/bot");
    expect(
      parseAdminSettings({ ...env, ADMIN_BOT_URL: "http://localhost:4250", ADMIN_BOT_TOKEN: TOKEN }),
    ).toMatchObject({ bot: { url: "http://localhost:4250", token: TOKEN } });
    for (const [url, why] of [
      ["https://127.0.0.1:4250", "ADMIN_BOT_URL must be an http URL on loopback"],
      ["http://10.0.0.2:4250", "ADMIN_BOT_URL must be an http URL on loopback"],
      ["not a url", "ADMIN_BOT_URL is not a URL"],
    ])
      expect(parseAdminSettings({ ...env, ADMIN_BOT_URL: url, ADMIN_BOT_TOKEN: TOKEN })).toEqual({ off: why });
    expect(parseAdminSettings({ ...env, ADMIN_BOT_URL: "http://127.0.0.1:4250", ADMIN_BOT_TOKEN: "short" })).toEqual({
      off: "ADMIN_BOT_TOKEN must be at least 32 characters",
    });
    const both = { ...bot, ADMIN_INDEXER_URL: "http://127.0.0.1:4201", ADMIN_INDEXER_TOKEN: "i".repeat(40) };
    expect(parseAdminSettings(both, read)).toMatchObject({
      indexer: { url: "http://127.0.0.1:4201", token: "i".repeat(40) },
      bot: { url: "http://127.0.0.1:4250", token: TOKEN },
    });
  });

  test("Pretzel's private API under the same rule", () => {
    const TOKEN = "z".repeat(40);
    expect(parseAdminSettings(env)).toMatchObject({ pretzel: null });
    const on = { ...env, ADMIN_PRETZEL_URL: "http://127.0.0.1:4300", ADMIN_PRETZEL_TOKEN: TOKEN };
    expect(parseAdminSettings(on)).toMatchObject({ pretzel: { url: "http://127.0.0.1:4300", token: TOKEN } });
    expect(parseAdminSettings({ ...on, ADMIN_PRETZEL_URL: "http://10.0.0.2:4300" })).toEqual({
      off: "ADMIN_PRETZEL_URL must be an http URL on loopback",
    });
    expect(parseAdminSettings({ ...on, ADMIN_PRETZEL_TOKEN: "short" })).toEqual({
      off: "ADMIN_PRETZEL_TOKEN must be at least 32 characters",
    });
  });

  test("Vitrine's private API under the same rule", () => {
    const TOKEN = "v".repeat(40);
    expect(parseAdminSettings(env)).toMatchObject({ vitrine: null });
    const on = { ...env, ADMIN_VITRINE_URL: "http://127.0.0.1:4320/", ADMIN_VITRINE_TOKEN: TOKEN };
    expect(parseAdminSettings(on)).toMatchObject({ vitrine: { url: "http://127.0.0.1:4320", token: TOKEN } });
    expect(parseAdminSettings({ ...on, ADMIN_VITRINE_URL: "http://10.0.0.2:4320" })).toEqual({
      off: "ADMIN_VITRINE_URL must be an http URL on loopback",
    });
    expect(parseAdminSettings({ ...on, ADMIN_VITRINE_TOKEN: "short" })).toEqual({
      off: "ADMIN_VITRINE_TOKEN must be at least 32 characters",
    });
  });

  test("cookies are HttpOnly, Secure over https, scoped to the panel; state changes only from the site's origin", () => {
    expect(cookieNames(S).session).toBe("__Secure-brot-admin");
    expect(cookieNames({ secure: false }).session).toBe("brot-admin");
    expect(cookieOptions(S, "session", 60)).toEqual({
      ...{ httpOnly: true, secure: true, sameSite: "lax", path: "/dev0x/admin", maxAge: 60 },
    });
    expect(cookieOptions(S, "challenge", 60).sameSite).toBe("strict");
    const from = (origin?: string) =>
      new Request("https://brot.markets/dev0x/admin/auth/session", {
        method: "POST",
        headers: origin ? { origin } : {},
      });
    expect([fromOwnOrigin(from("https://brot.markets"), S), fromOwnOrigin(from("https://evil.example"), S)]).toEqual([
      true,
      false,
    ]);
    expect(fromOwnOrigin(from(), S)).toBe(false);
  });

  test("each wallet's role, read by the server: address=Role pairs, a bad one named by its position only", () => {
    const LUCAS = "ET2uprWxTomQ6E5NMMcYjn7uzSNT1UvZzK6H8LMoErkN";
    const TEAM = "3EgrFsDDBks8zG31rquNvtP1BR91BVArypwtiBg6XwMz";
    expect(parseRoles(undefined)).toEqual(new Map());
    expect(parseRoles(` ${LUCAS}=COO & CLO , ${TEAM} = Head Baker · CEO `)).toEqual(
      new Map([
        [LUCAS, "COO & CLO"],
        [TEAM, "Head Baker · CEO"],
      ]),
    );
    for (const bad of [
      `${LUCAS}`,
      `${LUCAS}=`,
      "notAnAddress=COO",
      `${LUCAS}=<b>`,
      `${LUCAS}=${"x".repeat(ROLE_MAX + 1)}`,
    ])
      expect(parseRoles(`${TEAM}=CTO,${bad}`)).toEqual({ bad: 2 });
    expect(parseRoles(`${LUCAS}=COO,${LUCAS}=CTO`)).toEqual({ bad: 2 });
    expect(parseAdminSettings({ ...env, ADMIN_WALLET_ROLES: `${LUCAS}=COO` })).toMatchObject({
      roles: new Map([[LUCAS, "COO"]]),
    });
    const off = parseAdminSettings({ ...env, ADMIN_WALLET_ROLES: `${LUCAS}=COO,secret-looking-text` });
    expect(off).toEqual({ off: 'ADMIN_WALLET_ROLES entry 2 is not "address=Role"' });
  });

  test("the board's service (Brioche) under the same rule as the bot's", () => {
    const TOKEN = "r".repeat(40);
    expect(parseAdminSettings(env)).toMatchObject({ brioche: null });
    const on = { ...env, ADMIN_BRIOCHE_URL: "http://127.0.0.1:4310/", ADMIN_BRIOCHE_TOKEN: TOKEN };
    expect(parseAdminSettings(on)).toMatchObject({ brioche: { url: "http://127.0.0.1:4310", token: TOKEN } });
    expect(parseAdminSettings({ ...on, ADMIN_BRIOCHE_URL: "http://10.0.0.2:4310" })).toEqual({
      off: "ADMIN_BRIOCHE_URL must be an http URL on loopback",
    });
    expect(parseAdminSettings({ ...on, ADMIN_BRIOCHE_TOKEN: "short" })).toEqual({
      off: "ADMIN_BRIOCHE_TOKEN must be at least 32 characters",
    });
  });
});
