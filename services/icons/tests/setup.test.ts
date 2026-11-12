/**
 * Purpose: the icon service's settings and its prefetch (Sprint 43 §7.2): the refusals that stop a start (no RPC, a
 *          public bind, a cache directory that is relative or inside the repository, a gateway that is not https, a
 *          campaign list that is not on loopback) and the defaults; then the campaigns' tokens: the graduation pools
 *          read from the read API's pages, and each pool's base mint read from a real DBC pool's bytes, a refused pool
 *          naming none; the token list's settings and the RPC's credential file (§7.4). Filter: `bun test services/icons -t "icon setup"`.
 * Version: 0.2.0 (the token list's settings; 0.1.0, the settings and the prefetch)
 * Sprint:  43 (the token beside its ticker)
 */
import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { SolanaRpc } from "@brot/sdk/read";

import { loadIconsConfig } from "../src/config";
import { campaignPools, poolMints } from "../src/prefetch";
import { FIXTURES, fixtureBytes } from "../../../tests/brot/readers";

const BASE = { ICONS_RPC_URL: "https://rpc.example/?api-key=x", ICONS_DIR: "/var/lib/brot-icons" };
const REPO = "/srv/brot";

describe("icon setup", () => {
  test("the defaults, and every refusal names its variable", () => {
    const c = loadIconsConfig(BASE, REPO);
    expect([c.host, c.port, c.dir, c.hiddenFile, c.campaignsUrl, c.prefetchMs]).toEqual([
      "127.0.0.1",
      4204,
      "/var/lib/brot-icons",
      null,
      null,
      600_000,
    ]);
    expect(c.gateways).toEqual({ ipfs: null, arweave: null });
    const refusals: [Record<string, string>, string][] = [
      [{ ICONS_RPC_URL: "" }, "ICONS_RPC_URL"],
      [{ ICONS_HOST: "0.0.0.0" }, "ICONS_HOST"],
      [{ ICONS_DIR: "cache" }, "ICONS_DIR"],
      [{ ICONS_DIR: "/srv/brot/services/icons/cache" }, "outside the repository"],
      [{ ICONS_IPFS_GATEWAY: "http://gw.example" }, "ICONS_IPFS_GATEWAY"],
      [{ ICONS_CAMPAIGNS_URL: "http://api.example:4220" }, "ICONS_CAMPAIGNS_URL"],
      [{ ICONS_PORT: "-1" }, "ICONS_PORT"],
    ];
    for (const [change, message] of refusals)
      expect(() => loadIconsConfig({ ...BASE, ...change }, REPO)).toThrow(message);
    const named = loadIconsConfig(
      { ...BASE, ICONS_IPFS_GATEWAY: "https://gw.example/", ICONS_CAMPAIGNS_URL: "http://127.0.0.1:4402" },
      REPO,
    );
    expect([named.gateways.ipfs, named.campaignsUrl]).toEqual(["https://gw.example", "http://127.0.0.1:4402"]);
  });

  test("the token list's settings (§7.4), and the RPC from a credential file", () => {
    const off = loadIconsConfig(BASE, REPO);
    expect([off.tokens, off.tokensMs]).toEqual([null, 3_600_000]);
    const on = loadIconsConfig({ ...BASE, ICONS_TOKENS: "devnet", ICONS_TOKENS_MS: "600000" }, REPO);
    expect([on.tokens, on.tokensMs]).toEqual(["devnet", 600_000]);
    expect(() => loadIconsConfig({ ...BASE, ICONS_TOKENS: "testnet" }, REPO)).toThrow("ICONS_TOKENS");
    const dir = mkdtempSync(join(tmpdir(), "brot-icons-cred-"));
    const file = join(dir, "rpc-url");
    writeFileSync(file, "https://rpc.example/?api-key=from-file\n");
    const { ICONS_RPC_URL: _, ...rest } = BASE;
    expect(loadIconsConfig({ ...rest, ICONS_RPC_URL_FILE: file }, REPO).rpcUrl).toBe(
      "https://rpc.example/?api-key=from-file",
    );
    expect(() => loadIconsConfig({ ...rest, ICONS_RPC_URL_FILE: join(dir, "missing") }, REPO)).toThrow(
      "ICONS_RPC_URL_FILE could not be read",
    );
    rmSync(dir, { recursive: true, force: true });
  });

  test("the graduation pools of every page of the campaign list", async () => {
    const asked: string[] = [];
    const page = (offset: number) => ({
      total: 150,
      campaigns:
        offset === 0
          ? [
              { kind: "DbcGraduated", metric_account: "P1" },
              { kind: "PriceTouch", metric_account: "F1" },
            ]
          : [
              { kind: "DbcGraduated", metric_account: "P2" },
              { kind: "DbcGraduated", metric_account: "P1" },
            ],
    });
    const get = (async (url: URL) => {
      asked.push(url.search);
      return Response.json(page(Number(url.searchParams.get("offset"))));
    }) as unknown as typeof fetch;
    expect(await campaignPools("http://127.0.0.1:4402", get)).toEqual(["P1", "P2"]);
    expect(asked).toEqual(["?limit=100&offset=0", "?limit=100&offset=100"]);
  });

  test("a real DBC pool names its base mint; another account names none", async () => {
    const pool = FIXTURES["dbc-pool-stage0"];
    const accounts: Record<string, { owner: string; data: Uint8Array }> = {
      [pool.address]: { owner: pool.owner, data: fixtureBytes("dbc-pool-stage0") },
      EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: { owner: pool.owner, data: new Uint8Array(10) },
    };
    const rpc = {
      getMultipleAccounts: (keys: string[]) => ({
        send: async () => ({
          value: keys.map((k) =>
            accounts[k]
              ? { owner: accounts[k].owner, data: [Buffer.from(accounts[k].data).toString("base64"), "base64"] }
              : null,
          ),
        }),
      }),
    } as unknown as SolanaRpc;
    const mints = await poolMints(rpc, [pool.address, "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"]);
    expect(mints).toEqual(["6PW26Tqsuc6qeNK6Cp7mWj1KuM1X7NUCG97x6MJHBAGS"]);
  });
});
