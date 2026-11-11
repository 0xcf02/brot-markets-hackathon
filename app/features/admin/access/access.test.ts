/**
 * Purpose: the admin panel's access, end to end without a browser: the team's list (addresses only, no repeats), the
 *          signed message's layout, the sealed values (another kind, late, from the future or altered by a byte open
 *          to nothing), a real Ed25519 key signing its challenge into a session, and every refusal: a wallet off the
 *          list, another wallet's signature, another text, a replay, an expired challenge, a wallet removed from the
 *          list later. The settings and the cookies: settings.test.ts.
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSync, sign } from "node:crypto";
import { getBase58Decoder } from "@solana/kit";

import { isAdminWallet, parseAllowlist } from "./allowlist";
import { verifyWalletSignature } from "./ed25519";
import { signInMessage } from "./message";
import { readSession } from "./session";
import type { AdminSettings } from "./settings";
import { completeSignIn, issueChallenge, spendNonce } from "./sign-in";
import { open, seal } from "./token";

/** A fresh Ed25519 key: its Solana address and a signer of raw bytes. */
function keypair() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const x = publicKey.export({ format: "jwk" }).x ?? "";
  const wallet = getBase58Decoder().decode(Buffer.from(x, "base64url"));
  return { wallet, sign: (bytes: Uint8Array) => new Uint8Array(sign(null, bytes, privateKey)) };
}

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
const NOW = 1_800_000_000;
const team = keypair();
const outsider = keypair();
const LIST = [team.wallet];
const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");

describe("the team's list and the signed message", () => {
  test("addresses only, in order, without repeats; the rest is named as invalid", () => {
    const parsed = parseAllowlist(` ${team.wallet}, ${team.wallet}\nnot-an-address ${outsider.wallet}`);
    expect(parsed).toEqual({ wallets: [team.wallet, outsider.wallet], invalid: ["not-an-address"] });
    expect(parseAllowlist(undefined)).toEqual({ wallets: [], invalid: [] });
    expect([isAdminWallet(team.wallet, LIST), isAdminWallet(outsider.wallet, LIST), isAdminWallet(null, LIST)]).toEqual(
      [true, false, false],
    );
  });

  test("the message is Sign-In With Solana's layout, naming the site and nothing the browser chose", () => {
    const text = signInMessage({
      ...{ origin: S.origin, path: "/dev0x/admin", wallet: team.wallet, chain: "devnet", nonce: "ab12" },
      ...{ issuedAt: NOW, expiresAt: NOW + 300 },
    });
    expect(text.split("\n")).toEqual([
      "brot.markets wants you to sign in with your Solana account:",
      team.wallet,
      "",
      expect.stringContaining("moves no SOL"),
      "",
      "URI: https://brot.markets/dev0x/admin",
      "Version: 1",
      "Chain ID: devnet",
      "Nonce: ab12",
      "Issued At: 2027-01-15T08:00:00.000Z",
      "Expiration Time: 2027-01-15T08:05:00.000Z",
    ]);
  });
});

describe("the sealed values", () => {
  const value = { k: "session" as const, w: team.wallet, iat: NOW, exp: NOW + 60 };
  test("open what this server sealed, of the kind asked, while current", () => {
    expect(open(seal(value, SECRET), "session", SECRET, NOW)).toEqual(value);
    expect(open(seal(value, SECRET), "challenge", SECRET, NOW)).toBeNull();
    expect(open(seal(value, SECRET), "session", SECRET, NOW + 60)).toBeNull();
    expect(open(seal({ ...value, iat: NOW + 120, exp: NOW + 600 }, SECRET), "session", SECRET, NOW)).toBeNull();
    expect(open(seal(value, "x".repeat(48)), "session", SECRET, NOW)).toBeNull();
  });
  test("a changed byte, a forged body or garbage opens to nothing", () => {
    const token = seal(value, SECRET);
    const [v, body, tag] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ ...value, w: outsider.wallet })).toString("base64url");
    expect(open(`${v}.${forged}.${tag}`, "session", SECRET, NOW)).toBeNull();
    const flipped = `${tag.slice(0, -1)}${tag.endsWith("A") ? "B" : "A"}`;
    expect(open(`${v}.${body}.${flipped}`, "session", SECRET, NOW)).toBeNull();
    for (const junk of [undefined, "", "v1..", "v2.a.b", "nonsense"])
      expect(open(junk, "session", SECRET, NOW)).toBeNull();
  });
});

describe("the sign-in", () => {
  const signIn = (who = team, at = NOW, nonce = `n${Math.random()}`) => {
    const challenge = issueChallenge(S, team.wallet, at, LIST, nonce);
    if (!challenge.ok) throw new Error(challenge.code);
    const signature = b64(who.sign(new TextEncoder().encode(challenge.message)));
    return { challenge, signature };
  };

  test("a team wallet's signature of its challenge opens a session of eight hours", () => {
    const { challenge, signature } = signIn();
    const done = completeSignIn(S, challenge.token, { signature }, NOW + 10, LIST);
    expect(done).toMatchObject({ ok: true, wallet: team.wallet, expiresAt: NOW + 10 + 8 * 3_600 });
    if (!done.ok) return;
    expect(readSession(done.token, S, NOW + 20, LIST)).toEqual({ wallet: team.wallet, expiresAt: done.expiresAt });
    expect(readSession(done.token, S, done.expiresAt, LIST)).toBeNull();
    expect(readSession(done.token, S, NOW + 20, [outsider.wallet])).toBeNull();
  });

  test("a wallet off the list gets no challenge", () => {
    expect(issueChallenge(S, outsider.wallet, NOW, LIST)).toMatchObject({
      ok: false,
      status: 403,
      code: "not_on_team",
    });
    expect(issueChallenge(S, 42, NOW, LIST)).toMatchObject({ ok: false, code: "not_on_team" });
  });

  test("another wallet's signature, another text, a malformed one, a late one or a replay opens nothing", () => {
    const theirs = signIn(outsider);
    expect(completeSignIn(S, theirs.challenge.token, { signature: theirs.signature }, NOW, LIST)).toMatchObject({
      code: "bad_signature",
    });
    const { challenge } = signIn();
    const other = b64(team.sign(new TextEncoder().encode(`${challenge.message} `)));
    expect(completeSignIn(S, challenge.token, { signature: other }, NOW, LIST)).toMatchObject({
      code: "bad_signature",
    });
    expect(completeSignIn(S, challenge.token, { signature: "abc" }, NOW, LIST)).toMatchObject({ status: 400 });
    expect(completeSignIn(S, challenge.token, null, NOW, LIST)).toMatchObject({ status: 400 });
    const late = signIn();
    expect(completeSignIn(S, late.challenge.token, { signature: late.signature }, NOW + 300, LIST)).toMatchObject({
      code: "challenge_expired",
    });
    expect(completeSignIn(S, undefined, { signature: late.signature }, NOW, LIST)).toMatchObject({
      code: "challenge_expired",
    });
    const once = signIn();
    expect(completeSignIn(S, once.challenge.token, { signature: once.signature }, NOW, LIST).ok).toBe(true);
    expect(completeSignIn(S, once.challenge.token, { signature: once.signature }, NOW, LIST)).toMatchObject({
      code: "challenge_used",
    });
    const dropped = signIn();
    expect(
      completeSignIn(S, dropped.challenge.token, { signature: dropped.signature }, NOW, [outsider.wallet]),
    ).toMatchObject({ code: "not_on_team" });
  });

  test("a spent nonce is forgotten once its challenge has expired", () => {
    expect(spendNonce("forget-me", NOW + 5, NOW)).toBe(true);
    expect(spendNonce("forget-me", NOW + 5, NOW + 1)).toBe(false);
    expect(spendNonce("forget-me", NOW + 400, NOW + 6)).toBe(true);
  });

  test("the signature check refuses what is not an address or not 64 bytes", () => {
    const bytes = new Uint8Array([1, 2, 3]);
    expect(verifyWalletSignature("nope", bytes, team.sign(bytes))).toBe(false);
    expect(verifyWalletSignature(team.wallet, bytes, new Uint8Array(63))).toBe(false);
    expect(verifyWalletSignature(team.wallet, bytes, team.sign(bytes))).toBe(true);
  });
});
