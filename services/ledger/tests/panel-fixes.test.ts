/**
 * Purpose: Sprint 33's fix round on the ledger's panel side, no cluster: the overview cut by role (a record signer sees
 *          names, earnings and the transfer programs' signing files; any other team wallet sees no name, earning or
 *          file; the voucher authority sees only the vouchers, with their file); a name set again after an erasure only
 *          once a new consent is recorded; a signed `private.set` never applied twice, not even after a restart; a
 *          forged signature never spends a real request's nonce; the panel's token refused when it is the price routes';
 *          the KOL records in a wallet's export; and a voucher line marked once the indexer holds its load.
 * Version: 0.1.0
 * Sprint:  33 (the team panel for v5, its fix round)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner, getBase58Decoder, signBytes, type KeyPairSigner } from "@solana/kit";

import { openStore } from "../../indexer/src/db/store";
import { exportWallet } from "../src/bd/private";
import { loadLedgerConfig } from "../src/config";
import { BD, LEVAIN, payoutDomain, SPONSORS } from "../src/domains";
import { panelOverview } from "../src/panel/overview";
import { createPanelRoutes, PANEL_PREFIX } from "../src/panel/routes";
import { viewFor } from "../src/panel/views";
import { openVoucherLines } from "../src/panel/voucher-lines";
import { openDomain } from "../src/store";
import { FEB } from "./statement-kit";

const b58 = getBase58Decoder();
const TOKEN = "p".repeat(40);
const sign = async (k: KeyPairSigner, text: string) =>
  b58.decode(await signBytes(k.keyPair.privateKey, new TextEncoder().encode(text)));

async function world() {
  const team = await generateKeyPairSigner();
  const files = {
    bd: openDomain(":memory:", BD),
    sponsors: openDomain(":memory:", SPONSORS),
    levain: openDomain(":memory:", LEVAIN),
  };
  let now = FEB;
  const routesOf = () =>
    createPanelRoutes({
      ...{ token: TOKEN, files, payouts: {}, crumbs: null, statements: null },
      ...{ signers: [team.address], voucherAuthority: null, now: () => now },
    });
  let routes = routesOf();
  const call = (path: string, body: unknown) =>
    routes(
      new Request(`http://127.0.0.1${PANEL_PREFIX}${path}`, {
        method: "POST",
        headers: { authorization: `Bearer ${TOKEN}` },
        body: JSON.stringify(body),
      }),
      new URL(`http://127.0.0.1${PANEL_PREFIX}${path}`),
    );
  const record = async (kind: string, subject: string, body: unknown) => {
    now += 1;
    const { message } = (await (await call("records/levain/draft", { kind, subject, body })).json()) as {
      message: string;
    };
    return call("records/levain", { message, signer: team.address, signature: await sign(team, message) });
  };
  const asked = async (name: string) => {
    const ask = {
      purpose: "private.set",
      wallet: team.address,
      domain: "levain",
      subject: "kol-1",
      payload: { displayName: name },
    };
    const { message } = (await (await call("requests", ask)).json()) as { message: string };
    return { message, signature: await sign(team, message) };
  };
  return { team, files, call, record, asked, restart: () => (routes = routesOf()) };
}

describe("the panel's ledger after the fix round", () => {
  test("the overview by role: names and files for a signer, none for a viewer, vouchers only for their authority", () => {
    const vouchers = openDomain(":memory:", payoutDomain("vouchers"));
    const bd = openDomain(":memory:", payoutDomain("bd"));
    for (const [ledger, n] of [
      [vouchers, 1],
      [bd, 1],
    ] as const)
      ledger.db.run(
        `INSERT INTO batches (batch, payer, statement, as_of_slot, rent_min, total, prepared_at, lines_digest, plan_sha256,
           not_after, prepare_slot, multisig, usdc_mint, usdc_total, plan_text) VALUES (?, 'P', 's', '1', '0', '1', ?, 'd', 'h', 0,
           '1', 'M', NULL, '0', '{"plan":1}')`,
        [n, FEB],
      );
    const files = {
      bd: openDomain(":memory:", BD),
      sponsors: openDomain(":memory:", SPONSORS),
      levain: openDomain(":memory:", LEVAIN),
    };
    const full = {
      ...panelOverview({ files, payouts: { vouchers, bd }, crumbs: null, now: FEB }),
      statements: { state: "off" },
    };
    const signer = viewFor(full, "signer");
    expect(signer.payouts.bd![0]!.plan).toBe('{"plan":1}');
    expect(signer.payouts.vouchers![0]!.plan).toBeUndefined();
    const viewer = viewFor(full, "viewer");
    expect(viewer.payouts.bd![0]!.plan).toBeUndefined();
    const auth = viewFor(full, "vouchers");
    expect(auth.payouts.bd).toBeNull();
    expect(auth.payouts.vouchers![0]!.plan).toBe('{"plan":1}');
    expect([auth.bds, auth.kols, auth.sponsors, auth.statements]).toEqual([[], [], [], { state: "off" }]);
  });

  test("a name after an erasure needs a new consent; a signed request applies once, even after a restart", async () => {
    const w = await world();
    expect((await w.record("kol.add", "new", { wallet: (await generateKeyPairSigner()).address })).status).toBe(200);
    const first = await w.asked("Partner");
    expect((await w.call("private/levain", first)).status).toBe(200);
    w.restart(); // the memory of nonces is gone; the file's is not
    expect(await (await w.call("private/levain", first)).json()).toMatchObject({ error: { code: "refused" } });
    expect((await w.record("private.erased", "kol-1", {})).status).toBe(200);
    const again = await w.asked("Partner again");
    expect(
      ((await (await w.call("private/levain", again)).json()) as { error: { message: string } }).error.message,
    ).toContain("consent");
    expect((await w.record("private.consent", "kol-1", {})).status).toBe(200);
    expect((await w.call("private/levain", await w.asked("Partner again"))).status).toBe(200);
  });

  test("a forged signature never spends the real request's nonce", async () => {
    const w = await world();
    await w.record("kol.add", "new", { wallet: (await generateKeyPairSigner()).address });
    const real = await w.asked("Partner");
    const forged = { message: real.message, signature: await sign(await generateKeyPairSigner(), real.message) };
    expect((await w.call("private/levain", forged)).status).toBe(401);
    expect((await w.call("private/levain", real)).status).toBe(200);
  });

  test("the panel's token is its own; a wallet's export carries its KOL records", async () => {
    const env = { LEDGER_DATA_DIR: "/tmp/x", LEDGER_PRICE_SOURCE: "off", LEDGER_ADMIN_TOKEN: TOKEN };
    expect(() => loadLedgerConfig({ ...env, LEDGER_PANEL_TOKEN: TOKEN })).toThrow("must differ");
    expect(loadLedgerConfig({ ...env, LEDGER_PANEL_TOKEN: "q".repeat(40) }).panelToken).toBe("q".repeat(40));
    const w = await world();
    const kol = (await generateKeyPairSigner()).address;
    await w.record("kol.add", "new", { wallet: kol });
    const out = exportWallet({ ...w.files, payouts: [] }, kol);
    expect(out.kols.map((r) => r.kind)).toEqual(["kol.add"]);
  });

  test("a voucher line is marked once seen loaded, in any status, by the indexer or the ledger", () => {
    const vouchers = openDomain(":memory:", payoutDomain("vouchers"));
    vouchers.db.run(`INSERT INTO payouts (batch, idx, wallet, amount, asset, status, nonce) VALUES
      (1, 0, 'A', '10', 'sol', 'prepared', '1048576'), (1, 1, 'B', '10', 'sol', 'prepared', '1048577'),
      (1, 2, 'C', '10', 'sol', 'prepared', '1048578'), (1, 3, 'C', '10', 'sol', 'landed', '1048578')`);
    const indexer = openStore(":memory:");
    // A spent voucher's account is closed: only its record says it was loaded (fix round 2).
    indexer.db.run(`INSERT INTO vouchers (voucher, generation, baker, loaded_by, lamports, nonce, expires_at, state)
      VALUES ('V', 1, 'A', 'L', '10', '1048576', 0, 'spent')`);
    expect(openVoucherLines(vouchers, indexer).lines.map((l) => [l.baker, l.loaded])).toEqual([
      ["A", true],
      ["B", false],
      ["C", true],
    ]);
    expect(openVoucherLines(vouchers, null).lines.map((l) => l.loaded)).toEqual([null, null, true]);
  });
});
