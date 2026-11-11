/**
 * Purpose: Sprint 33's fix round 2 on the ledger's panel side, no cluster: through the route, a team wallet that is not
 *          a record signer gets a BD with no private fields and statements with no earnings, a record signer gets the
 *          name, and the voucher authority gets no registry and no statement; the view's blanking of earnings on rows
 *          that exist; the global limit on signature checks, which no client header rotates; the caps of the nonce map
 *          and of a limiter's keys; a record whose body names another kind is never taken for an erasure; and a BD's
 *          export carries the KOL records naming its wallet. Each test has a hard timeout.
 * Version: 0.1.0
 * Sprint:  33 (the team panel for v5, its fix round 2)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner, getBase58Decoder, signBytes } from "@solana/kit";

import { exportBd, setPrivate } from "../src/bd/private";
import { appendBdRecord } from "../src/bd/registry";
import { createLimiter } from "../src/crumbs/challenges";
import { BD, LEVAIN, PRICES, SPONSORS } from "../src/domains";
import { createBdRoutes } from "../src/panel/bd-route";
import { LIMITER_KEYS, PANEL_LIMITS } from "../src/panel/http";
import { appendKolRecord } from "../src/panel/kols";
import { createRequestVerifier, issueRequest } from "../src/panel/request";
import { createPanelRoutes, PANEL_PREFIX } from "../src/panel/routes";
import { viewFor } from "../src/panel/views";
import { writeRecord } from "../src/panel/writes";
import { openDomain } from "../src/store";
import { Chain, configWith, FEB, teamKey } from "./statement-kit";

const TOKEN = "p".repeat(40);
const b58 = getBase58Decoder();
const T = 10_000;

async function world() {
  const team = await teamKey();
  const [viewer, vouchers, bdWallet] = await Promise.all([1, 2, 3].map(() => generateKeyPairSigner()));
  const files = {
    bd: openDomain(":memory:", BD),
    sponsors: openDomain(":memory:", SPONSORS),
    levain: openDomain(":memory:", LEVAIN),
  };
  const body = { payout_wallet: bdWallet!.address, referred_by: null };
  await appendBdRecord(files.bd, await team.sign(files.bd, "bd", "bd.register", "bd-1", body, FEB), team.options(FEB));
  setPrivate(files.bd, "bd-1", { displayName: "BD One", contact: "one@example.com" }, { by: "role:admin", now: FEB });
  const chain = new Chain();
  chain.add(FEB, [configWith()]);
  const statements = { indexer: await chain.indexer(), prices: openDomain(":memory:", PRICES), ...files };
  const routes = createPanelRoutes({
    ...{ token: TOKEN, files, payouts: {}, crumbs: null, statements },
    ...{ signers: [team.signer.address], voucherAuthority: vouchers!.address, now: () => FEB + 5 },
  });
  const overview = async (as: string) =>
    (await (
      await routes(
        new Request(`http://127.0.0.1${PANEL_PREFIX}overview?as=${as}`, {
          headers: { authorization: `Bearer ${TOKEN}` },
        }),
        new URL(`http://127.0.0.1${PANEL_PREFIX}overview?as=${as}`),
      )
    ).json()) as Record<string, unknown> & { bds: { private: unknown }[]; statements: Record<string, unknown> };
  return { team, viewer: viewer!, vouchers: vouchers!, bdWallet: bdWallet!, files, statements, overview };
}

describe("what each panel wallet may see, through the route", () => {
  test("a viewer gets no name and no earning; a signer the name; the voucher authority no registry", async () => {
    const w = await world();
    const viewer = await w.overview(w.viewer.address);
    expect(viewer.role).toBe("viewer");
    expect(viewer.bds.map((b) => b.private)).toEqual([null]);
    expect(viewer.statements.state).toBe("ok");
    expect(viewer.statements.earned).toEqual({ bd: [], "sponsor-bd": [], "seeder-rebate": [] });
    const signer = await w.overview(w.team.signer.address);
    expect(signer.bds[0]!.private).toMatchObject({ name: "BD One", contact: "one@example.com" });
    const auth = await w.overview(w.vouchers.address);
    expect([auth.bds, auth.sponsors, auth.kols, auth.statements]).toEqual([[], [], [], { state: "off" }]);
  }, 20_000);

  test("the view blanks earnings that exist", () => {
    const row = { wallet: "W", lamports: "1", usdc: "0" };
    const o = {
      ...{ now: 0, bds: [], sponsors: [], kols: [], payouts: {}, wallet_changes: [], outflows: {}, crumbs_weeks: [] },
      statements: { state: "ok", earned: { bd: [row], "sponsor-bd": [row], "seeder-rebate": [row] } },
    };
    const viewer = viewFor(o as never, "viewer") as { statements: { earned: object } };
    expect(viewer.statements.earned).toEqual({ bd: [], "sponsor-bd": [], "seeder-rebate": [] });
    expect(
      (viewFor(o as never, "signer") as { statements: { earned: { bd: unknown[] } } }).statements.earned.bd,
    ).toEqual([row]);
  });
});

describe("bounded maps and limits", () => {
  test("the signature checks have one limit no client header rotates", async () => {
    const w = await world();
    const routes = createBdRoutes({ statements: w.statements, now: () => FEB + 5 });
    const message = issueRequest(
      { purpose: "bd.statement", wallet: w.bdWallet.address, domain: "bd", subject: "bd-1", payload: {} },
      FEB + 5,
    );
    const forged = b58.decode(new Uint8Array(64).fill(7));
    const statuses: number[] = [];
    for (let i = 0; i <= PANEL_LIMITS.verifyAll.count; i += 1) {
      const client = `client-${String(i).padStart(6, "0")}`;
      const request = new Request("http://127.0.0.1/v1/bd/statement", {
        method: "POST",
        headers: { "x-brot-client": client },
        body: JSON.stringify({ message, signature: forged }),
      });
      statuses.push((await routes(request, new URL(request.url))).status);
    }
    expect(statuses.slice(0, PANEL_LIMITS.verifyAll.count).every((s) => s === 401)).toBe(true);
    expect(statuses.at(-1)).toBe(429);
  }, 60_000);

  test("the nonce map and a limiter's keys are capped", async () => {
    const key = await generateKeyPairSigner();
    const verify = createRequestVerifier(() => T, 2);
    const signed = async () => {
      const message = issueRequest(
        { purpose: "vouchers.read", wallet: key.address, domain: "vouchers", subject: "open", payload: {} },
        T,
      );
      return {
        message,
        signature: b58.decode(await signBytes(key.keyPair.privateKey, new TextEncoder().encode(message))),
      };
    };
    const expect_ = { purpose: "vouchers.read" as const, domain: "vouchers" };
    await verify(await signed(), expect_);
    await verify(await signed(), expect_);
    await expect(verify(await signed(), expect_)).rejects.toThrow("too many");
    const limiter = createLimiter(() => T, LIMITER_KEYS);
    const one = { count: 1, seconds: 60 };
    for (let i = 0; i < LIMITER_KEYS.maxKeys; i += 1) limiter.take(`k${i}`, one);
    expect(limiter.take("past-the-cap-1", one)).toBe(true); // the shared overflow bucket's first
    expect(limiter.take("past-the-cap-2", one)).toBe(false); // the same bucket, full
    expect(limiter.size).toBe(LIMITER_KEYS.maxKeys + 1);
  }, 30_000);
});

describe("records", () => {
  test("a body naming another kind is never taken for an erasure; a BD's export carries its wallet's KOL record", async () => {
    const w = await world();
    const team = w.team;
    const signed = await team.sign(w.files.levain, "levain", "kol.add", "kol-1", { kind: "private.erased" }, FEB + 1);
    await expect(
      writeRecord(w.files, "levain", signed, { signers: [team.signer.address], now: FEB + 1 }),
    ).rejects.toThrow("the kol.add body");
    await appendKolRecord(
      w.files.levain,
      await team.sign(w.files.levain, "levain", "kol.add", "kol-1", { wallet: w.bdWallet.address }, FEB + 2),
      team.options(FEB + 2),
    );
    const out = exportBd({ ...w.files, payouts: [] }, "bd-1");
    expect(out.kols.map((r) => [r.kind, r.subject])).toEqual([["kol.add", "kol-1"]]);
  }, 20_000);
});
