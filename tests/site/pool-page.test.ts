/**
 * Purpose: a pool-average campaign on the site's pages (Sprint 43 section 6): its Raydium pool read for its token and
 *          the unit its prices are written in (real mainnet bytes behind a fake RPC), its prices per token from the
 *          page's "TICKER/QUOTE" and decimals' shift, and its window as the page shows it: waiting before entries close,
 *          the parts copied with their averages, a quiet part that voids, and the median, provisional until all 11
 *          are copied. Filter: `bun test tests/ -t "a pool-average campaign on the site's pages"`.
 * Version: 0.1.0
 * Sprint:  43 (the pool-price kind's site)
 */
import { describe, expect, test } from "bun:test";

import { freshWindow, poolEdges, type FetchedAccount, type SolanaRpc } from "@brot/sdk/read";

import { readCurveTokens } from "../../app/features/campaigns/curve-tokens";
import { poolAssetOf, poolShift, poolValueText } from "../../app/features/campaigns/pool-unit";
import { windowView } from "../../app/features/campaign-page/pool-window-view";
import { valueText } from "../../app/features/campaign-page/format";
import { FIXTURES, fixtureBytes } from "../brot/readers";

const fixture = (name: string): FetchedAccount => ({
  address: FIXTURES[name].address,
  owner: FIXTURES[name].owner,
  data: fixtureBytes(name),
});

/** An RPC that answers getMultipleAccounts and getAccountInfo from `accounts`, as a node does. */
function fakeRpc(accounts: readonly FetchedAccount[]): SolanaRpc {
  const byAddress = new Map(accounts.map((a) => [a.address, a]));
  const wire = (at: string) => {
    const a = byAddress.get(at);
    return a ? { owner: a.owner, data: [Buffer.from(a.data).toString("base64"), "base64"] } : null;
  };
  return {
    getMultipleAccounts: (addresses: string[]) => ({
      send: async () => ({ context: { slot: 1n }, value: addresses.map(wire) }),
    }),
    getAccountInfo: (at: string) => ({ send: async () => ({ context: { slot: 1n }, value: wire(at) }) }),
  } as unknown as SolanaRpc;
}

describe("a pool-average campaign on the site's pages", () => {
  test("the pool is read for its token and the unit its prices are written in", async () => {
    const pool = fixture("pool-cpmm-sol-active");
    const tokens = await readCurveTokens(fakeRpc([pool, fixture("pool-cpmm-sol-active-base")]), [pool.address], {
      pending: new Map(),
      settled: new Map(),
    });
    const token = tokens.get(pool.address);
    expect(token?.mint).toBe(FIXTURES["pool-cpmm-sol-active-base"].address);
    expect(token?.unit?.quote).toBe("SOL");
    expect(token?.unit?.quoteDecimals).toBe(9);
  });

  test("a price per token prints from the page's asset and shift, and plainly raw without them", () => {
    const unit = { quote: "SOL" as const, quoteDecimals: 9, baseDecimals: 6 };
    const asset = poolAssetOf("FLOAT", unit);
    expect(asset).toBe("FLOAT/SOL");
    expect(poolValueText(1n << 31n, poolShift(unit), asset)).toBe("0.0005 SOL");
    expect(valueText("average", 1n << 31n, poolShift(unit), asset)).toBe("0.0005 SOL");
    const usdc = { quote: "USDC" as const, quoteDecimals: 6, baseDecimals: 9 };
    expect(valueText("average", 5n << 32n, poolShift(usdc), poolAssetOf(null, usdc))).toBe("5,000 USDC");
    expect(valueText("average", 2_147_483_648n, 0, null)).toBe("2,147,483,648 (Q32.32)");
  });

  test("the window: waiting, copied with each part's average, quiet, and the median provisional until whole", () => {
    const c = { entriesCloseAt: 1_000n, deadlineAt: 1_000n + 11n * 600n };
    const edges = poolEdges(c.entriesCloseAt, c.deadlineAt) as bigint[];
    expect(windowView(c, null, 900n)).toMatchObject({ phase: "before", copied: 0, median: null, voids: false });
    // Part k averages (k + 1) << 32 per second: the cumulative grows by that times the part's length.
    const state = freshWindow(c.entriesCloseAt);
    let cumulative = 0n;
    edges.forEach((edge, k) => {
      if (k > 0) cumulative += (BigInt(k) << 32n) * (edge - edges[k - 1]);
      state.cumulative[k] = cumulative;
      state.stamp[k] = edge;
    });
    state.edgesMask = 0b1111; // edges 0 to 3: parts 1 to 3 copied
    const partial = windowView(c, state, 3_000n);
    expect(partial?.cells.map((cell) => cell.status).slice(0, 5)).toEqual([
      "copied",
      "copied",
      "copied",
      "waiting",
      "waiting",
    ]);
    expect([partial?.copied, partial?.final, partial?.median]).toEqual([3, false, 2n << 32n]);
    state.edgesMask = 0x0fff;
    const whole = windowView(c, state, c.deadlineAt + 1n);
    expect([whole?.phase, whole?.final, whole?.median, whole?.voids]).toEqual(["after", true, 6n << 32n, false]);
    state.quietMask = 1 << 4;
    expect(windowView(c, state, c.deadlineAt + 1n)?.cells[4].status).toBe("quiet");
    expect(windowView(c, state, c.deadlineAt + 1n)?.voids).toBe(true);
  });
});
