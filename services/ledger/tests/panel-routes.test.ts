/**
 * Purpose: the team panel's ledger routes and a BD's own statement (Sprint 33; panel/), no cluster, through the real
 *          handlers: no token, no answer; a record's draft, signed by a listed team wallet, appended with its signer
 *          kept, and the same text signed by any other wallet refused (no write without a team-signed message, the
 *          two-roles rule); the KOL whitelist and a subject's name by a signed request; the voucher batch's lines
 *          only for the voucher authority; the rate limit; and the two-users rule: a BD reads its own statement, and
 *          another BD's wallet asking for it is refused.
 * Version: 0.1.0
 * Sprint:  33 (the team panel for v5)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner, getBase58Decoder, signBytes, type KeyPairSigner } from "@solana/kit";

import { appendBdRecord } from "../src/bd/registry";
import { BD, LEVAIN, PRICES, SPONSORS } from "../src/domains";
import { createBdRoutes } from "../src/panel/bd-route";
import { createPanelRoutes, PANEL_PREFIX } from "../src/panel/routes";
import { REGISTRY_DELAY } from "../src/record-rows";
import { openDomain } from "../src/store";
import { Chain, configWith, FEB, teamKey } from "./statement-kit";

const TOKEN = "t".repeat(40);
const b58 = getBase58Decoder();
const sign = async (key: KeyPairSigner, text: string) =>
  b58.decode(await signBytes(key.keyPair.privateKey, new TextEncoder().encode(text)));

async function world() {
  const [team, stranger, vouchers] = await Promise.all([1, 2, 3].map(() => generateKeyPairSigner()));
  const files = {
    bd: openDomain(":memory:", BD),
    sponsors: openDomain(":memory:", SPONSORS),
    levain: openDomain(":memory:", LEVAIN),
  };
  let now = FEB;
  const routes = createPanelRoutes({
    ...{ token: TOKEN, files, payouts: {}, crumbs: null, statements: null },
    ...{ signers: [team!.address], voucherAuthority: vouchers!.address, now: () => now },
  });
  const call = (path: string, body?: unknown, token = TOKEN) =>
    routes(
      new Request(`http://127.0.0.1${PANEL_PREFIX}${path}`, {
        method: body === undefined ? "GET" : "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
      new URL(`http://127.0.0.1${PANEL_PREFIX}${path}`),
    );
  /** Drafts a record, has `key` sign it, and sends it. */
  const write = async (key: KeyPairSigner, domain: string, kind: string, subject: string, body: unknown) => {
    now += 1;
    const draft = (await (await call(`records/${domain}/draft`, { kind, subject, body })).json()) as {
      message: string;
    };
    return call(`records/${domain}`, {
      message: draft.message,
      signer: key.address,
      signature: await sign(key, draft.message),
    });
  };
  /** Asks for a request's text, has `key` sign it, and sends it to `path`. */
  const request = async (key: KeyPairSigner, path: string, ask: Record<string, unknown>) => {
    const { message } = (await (await call("requests", { wallet: key.address, ...ask })).json()) as { message: string };
    return call(path, { message, signature: await sign(key, message) });
  };
  return { team: team!, stranger: stranger!, vouchers: vouchers!, call, write, request };
}

describe("the panel's ledger routes", () => {
  test("no token, no answer; a GET of the overview with it", async () => {
    const w = await world();
    expect((await w.call(`overview?as=${w.team.address}`, undefined, "x".repeat(40))).status).toBe(401);
    const overview = (await (await w.call(`overview?as=${w.team.address}`)).json()) as {
      bds: unknown[];
      statements: { state: string };
    };
    expect(overview.bds).toEqual([]);
    expect(overview.statements.state).toBe("off");
  });

  test("a record needs a listed team wallet's signature, and keeps its signer", async () => {
    const w = await world();
    const bdWallet = (await generateKeyPairSigner()).address;
    const body = { payout_wallet: bdWallet, referred_by: null };
    const refused = await w.write(w.stranger, "bd", "bd.register", "new", body);
    expect(refused.status).toBe(403);
    expect(
      (await w.call("records/bd", { message: "x", signer: w.team.address, signature: "1".repeat(88) })).status,
    ).toBe(400);
    const ok = await w.write(w.team, "bd", "bd.register", "new", body);
    expect(await ok.json()).toEqual({ seq: 1 });
    const overview = (await (await w.call(`overview?as=${w.team.address}`)).json()) as {
      bds: { id: string; wallets: { signer: string }[] }[];
    };
    expect(overview.bds.map((b) => [b.id, b.wallets[0]!.signer])).toEqual([["bd-1", w.team.address]]);
  });

  test("the KOL whitelist and a name by a signed request; a stranger's request writes nothing", async () => {
    const w = await world();
    const kol = (await generateKeyPairSigner()).address;
    expect((await w.write(w.team, "levain", "kol.add", "new", { wallet: kol })).status).toBe(200);
    expect((await w.write(w.team, "levain", "kol.add", "new", { wallet: kol })).status).toBe(400); // on the list
    const ask = { purpose: "private.set", domain: "levain", subject: "kol-1", payload: { displayName: "Partner one" } };
    expect((await w.request(w.stranger, "private/levain", ask)).status).toBe(400);
    expect((await w.request(w.team, "private/levain", ask)).status).toBe(200);
    expect((await w.write(w.team, "levain", "kol.remove", "kol-1", { reason: "contract" })).status).toBe(200);
    const { kols } = (await (await w.call(`overview?as=${w.team.address}`)).json()) as {
      kols: Record<string, unknown>[];
    };
    expect(kols[0]).toMatchObject({ id: "kol-1", wallet: kol, reason: "contract", private: { name: "Partner one" } });
  });

  test("a voucher batch's lines only for the voucher authority's signed request", async () => {
    const w = await world();
    const ask = { purpose: "vouchers.read", domain: "vouchers", subject: "open", payload: {} };
    expect((await w.request(w.team, "vouchers/batch", ask)).status).toBe(403);
    expect(await (await w.request(w.vouchers, "vouchers/batch", ask)).json()).toEqual({ batch: null, lines: [] });
  });

  test("each signer's writes are limited", async () => {
    const w = await world();
    const statuses: number[] = [];
    for (let i = 0; i < 32; i += 1)
      statuses.push(
        (await w.write(w.team, "levain", "kol.add", "new", { wallet: (await generateKeyPairSigner()).address })).status,
      );
    expect(statuses.filter((s) => s === 200)).toHaveLength(30);
    expect(statuses.at(-1)).toBe(429);
  });
});

describe("a BD's own statement", () => {
  test("its payout wallet reads it; another BD's wallet is refused", async () => {
    const [one, two] = await Promise.all([generateKeyPairSigner(), generateKeyPairSigner()]);
    const team = await teamKey();
    const bd = openDomain(":memory:", BD);
    let at = FEB;
    for (const [id, wallet] of [
      ["bd-1", one],
      ["bd-2", two],
    ] as const) {
      at += 1;
      const body = { payout_wallet: wallet.address, referred_by: null };
      await appendBdRecord(bd, await team.sign(bd, "bd", "bd.register", id, body, at), team.options(at));
    }
    const chain = new Chain();
    chain.add(FEB, [configWith()]);
    const statements = {
      indexer: await chain.indexer(),
      prices: openDomain(":memory:", PRICES),
      bd,
      sponsors: openDomain(":memory:", SPONSORS),
    };
    let now = at; // a registration counts from REGISTRY_DELAY after the ledger recorded it
    const routes = createBdRoutes({ statements, now: () => now });
    const post = (route: string, body: unknown) =>
      routes(
        new Request(`http://127.0.0.1/v1/bd/${route}`, { method: "POST", body: JSON.stringify(body) }),
        new URL(`http://127.0.0.1/v1/bd/${route}`),
      );
    const read = async (key: KeyPairSigner, id: string) => {
      const { message } = (await (await post("challenge", { wallet: key.address, bd: id })).json()) as {
        message: string;
      };
      return post("statement", { message, signature: await sign(key, message) });
    };
    expect((await read(one, "bd-1")).status).toBe(403); // not in force yet: walletAt(bd, now)
    now = at + REGISTRY_DELAY;
    const own = await read(one, "bd-1");
    expect(own.status).toBe(200);
    expect(await own.json()).toMatchObject({ bd: "bd-1", months: [], campaigns: [] });
    const other = await read(two, "bd-1");
    expect(other.status).toBe(403);
    expect(((await other.json()) as { error: { code: string } }).error.code).toBe("not_this_bd");
    const { message } = (await (await post("challenge", { wallet: one.address, bd: "bd-1" })).json()) as {
      message: string;
    };
    expect((await post("statement", { message, signature: await sign(two, message) })).status).toBe(401);
  });
});
