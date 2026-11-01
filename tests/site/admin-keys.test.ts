/**
 * Purpose: the panel's Keys page's browser code against the services (Sprint 38): a key made in the browser has the
 *          shape the read API reads and the hash the API and the ledger compute (32 random bytes, never twice the
 *          same); the request text the browser writes for each act is the very text the ledger's keys/request.ts
 *          accepts, and, signed by a record signer, issues, rotates and revokes through the ledger's real routes, the
 *          ledger keeping the hash only; since the fix round, the text names the cluster, the browser's email rule is
 *          the ledger's, and an erase waits while the holder has another active key. Filter:
 *          `bun test tests/ -t "panel's Keys page"`.
 * Version: 0.2.0 (the fix round)
 * Sprint:  38 (the open API with keys, built switched off)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner, getBase58Decoder, signBytes } from "@solana/kit";

import { keyHashOf, makeKey } from "../../app/features/admin/keys/key-gen";
import { canonical, keyRequestText, looksLikeEmail as appEmail } from "../../app/features/admin/keys/request-text";
import { KeysListSchema, otherActive, type KeyView } from "../../app/features/admin/keys/schema";
import { keyHash, presentedKey } from "../../services/api/src/keyed/key";
import { looksLikeEmail as ledgerEmail, parseKeyRequest } from "../../services/ledger/src/keys/request";
import { createKeyPanelRoutes, KEYS_PANEL_PREFIX } from "../../services/ledger/src/keys/routes";
import { KEYS } from "../../services/ledger/src/keys/schema";
import { canonical as ledgerCanonical } from "../../services/ledger/src/records";
import { openDomain } from "../../services/ledger/src/store";

const TOKEN = "p".repeat(40);

describe("the panel's Keys page", () => {
  test("a browser-made key: the API's shape, the same hash everywhere, never twice the same", async () => {
    const made = await Promise.all(Array.from({ length: 50 }, () => makeKey()));
    for (const k of made) {
      expect(k.key).toMatch(/^brot_[0-9a-f]{12}_[A-Za-z0-9_-]{43}$/);
      expect(presentedKey(`Bearer ${k.key}`)).toEqual({ keyId: k.keyId, hash: k.hash });
      expect(k.hash).toBe(keyHash(k.key));
    }
    expect(new Set(made.map((k) => k.key)).size).toBe(50);
    expect(await keyHashOf("brot_000000000000_x")).toBe(keyHash("brot_000000000000_x"));
  });

  test("the browser's text is the ledger's, for each act; canonical JSON agrees", async () => {
    const wallet = (await generateKeyPairSigner()).address;
    const payloads = {
      issue: { quota_daily: 10, label: "Bot", hash: "a".repeat(64), contact: null },
      rotate: { new_key_id: "0123456789ab", new_hash: "b".repeat(64) },
      revoke: { erase: true },
    } as const;
    for (const [act, payload] of Object.entries(payloads) as [
      keyof typeof payloads,
      (typeof payloads)[keyof typeof payloads],
    ][]) {
      const text = keyRequestText({ act, wallet, cluster: "devnet", subject: "00000000aaaa", payload });
      expect(parseKeyRequest(text)).toMatchObject({ purpose: `keys.${act}`, wallet, subject: "00000000aaaa" });
      expect(canonical(payload)).toBe(ledgerCanonical(payload));
    }
  });

  test("signed by a record signer, the browser's acts go through the ledger's routes, which keep the hash only", async () => {
    const team = await generateKeyPairSigner();
    const store = openDomain(":memory:", KEYS);
    const routes = createKeyPanelRoutes({
      store,
      token: TOKEN,
      signers: [team.address],
      voucherAuthority: null,
      cluster: "devnet",
      now: () => Math.floor(Date.now() / 1_000),
    });
    const call = async (path: string, body?: unknown) => {
      const url = new URL(`http://127.0.0.1${KEYS_PANEL_PREFIX}${path}`);
      const init = {
        method: body ? "POST" : "GET",
        headers: { authorization: `Bearer ${TOKEN}` },
        body: body ? JSON.stringify(body) : undefined,
      };
      return routes(new Request(url, init), url);
    };
    const signed = async (text: string) => ({
      message: text,
      signature: getBase58Decoder().decode(await signBytes(team.keyPair.privateKey, new TextEncoder().encode(text))),
    });
    const first = await makeKey();
    const issue = { hash: first.hash, label: "Partner bot", contact: "@partner on Telegram", quota_daily: 500 };
    expect(
      (
        await call(
          "issue",
          await signed(
            keyRequestText({
              act: "issue",
              wallet: team.address,
              cluster: "devnet",
              subject: first.keyId,
              payload: issue,
            }),
          ),
        )
      ).status,
    ).toBe(200);
    const next = await makeKey();
    const rotate = { new_key_id: next.keyId, new_hash: next.hash };
    expect(
      (
        await call(
          "rotate",
          await signed(
            keyRequestText({
              act: "rotate",
              wallet: team.address,
              cluster: "devnet",
              subject: first.keyId,
              payload: rotate,
            }),
          ),
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await call(
          "revoke",
          await signed(
            keyRequestText({
              act: "revoke",
              wallet: team.address,
              cluster: "devnet",
              subject: next.keyId,
              payload: { erase: true },
            }),
          ),
        )
      ).status,
    ).toBe(200);
    const list = KeysListSchema.parse(await (await call(`list?as=${team.address}`)).json());
    expect(list.keys.map((k) => [k.key_id, k.status, k.erased])).toEqual(
      expect.arrayContaining([
        [first.keyId, "revoked", true],
        [next.keyId, "revoked", true],
      ]),
    );
    const everything = JSON.stringify(store.db.query("SELECT * FROM api_keys").all());
    expect(everything).not.toContain(first.key.slice(18));
    expect(everything).not.toContain(next.key.slice(18));
    expect(everything).toContain(first.hash);
  });

  test("the fix round: the email rule agrees with the ledger's; an erase waits for the holder's other keys", () => {
    const texts = ["a@b.co", "x at y dot com", "y [at] mail [dot] io", "@holder on Discord", "Acme bot", "Bot at work"];
    for (const t of texts) expect(appEmail(t)).toBe(ledgerEmail(t));
    const key = (key_id: string, holder_id: string, status: "active" | "revoked") =>
      ({ key_id, holder_id, status }) as KeyView;
    const keys = [key("00000000000a", "holder-1", "revoked"), key("00000000000b", "holder-1", "active")];
    expect(otherActive(keys, keys[0]!)).toBe(true);
    expect(otherActive(keys, keys[1]!)).toBe(false);
    expect(otherActive([keys[0]!], keys[0]!)).toBe(false);
  });
});
