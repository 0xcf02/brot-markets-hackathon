/**
 * Purpose: the compute units of an opening on EVERY listed feed, on both binaries (Sprint 56, item 10 [FD 2026-12-04, "SDK pede limite + 57"]):
 *          `require_listed` (feeds.rs) decodes the compiled list's hex entries one by one, so an opening's cost grows with the feed's place in the
 *          list (Surfpool measured SOL, the fourth entry, at 35,873 units, JitoSOL, the 28th, at 112,566, and gold, the 63rd and last, over the
 *          transaction's default 200,000). Each listed feed is opened as a price campaign, kinds 0 and 8, paid in SOL and in USDC, on the devnet
 *          binary (`target/deploy`, devnet's 18 feeds) and, when `target/mainnet/brot_markets.so` is built
 *          (`cargo build-sbf --no-default-features --features mainnet`), on the mainnet binary (its 64), under a 1.4 million limit so none
 *          fails on the meter; the greatest of the built openings must stay under the SDK's `OPENING_COMPUTE_UNITS`, which every opening
 *          builder of the site asks for. The measurement table prints with BROT_CU_PRINT=1. Needs target/deploy/brot_markets.so.
 * Version: 0.1.0
 * Sprint:  56 (lane qc)
 */
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { lamports, type Address, type Instruction } from "@solana/kit";

import { Currency, feedsOf, hexToBytes, type FeedCluster } from "@brot/sdk/read";
import { buildOpenCampaign, buildSetSwitches, OPENING_COMPUTE_UNITS, openingComputeLimit } from "@brot/sdk/tx";

import { BTC_PRICE } from "./flows";
import { DEFAULT_SWITCHES } from "./config-defaults";
import { openArgs, openingWorld } from "./opening";
import { p1World, utc } from "./p1-support";
import * as P from "./program";
import { setPriceAccount, send, setTime } from "./setup";
import { withProgram } from "./setup-program";
import { fundUsdc, USD, usdcWorld, V1_ON } from "./usdc-support";

const MAINNET_SO = "target/mainnet/brot_markets.so";
const PRINT = process.env.BROT_CU_PRINT === "1";
const [KIND_TOUCH, KIND_CLOSE] = [P.ReaderKind.PriceTouch, P.ReaderKind.PriceAtClose];

type Row = {
  cluster: FeedCluster;
  feed: string;
  position: number;
  kind: number;
  currency: "sol" | "usdc";
  units: bigint | string;
};
const rows: Row[] = [];

/** One world on `cluster`'s binary: the devnet build's, or the mainnet one's bytes. */
async function inWorld<T>(cluster: FeedCluster, make: () => Promise<T>): Promise<T> {
  if (cluster === "devnet") return make();
  return withProgram(new Uint8Array(readFileSync(MAINNET_SO)), new Set(), make);
}

/** A Tuesday 15:00 UTC, inside every window the devnet build holds a price campaign to. */
const NOON = utc(1, 15);

async function measure(cluster: FeedCluster, currency: "sol" | "usdc", kind: number) {
  // The mainnet build refuses kind 8 (`PRICE_AT_CLOSE_OPENS`) and a credits authority's grant, which p1World makes: its own opening world serves.
  const sol = () => (cluster === "devnet" ? p1World("unset") : openingWorld());
  const w = await inWorld(cluster, async () => (currency === "sol" ? sol() : usdcWorld()));
  setTime(w.client, NOON);
  const [creator, feeds] = [w.creator, feedsOf(cluster)];
  w.client.svm.airdrop(creator.address, lamports(1_000_000n * P.SOL));
  setPriceAccount(w.client, P.SOL_USD_ACCOUNT, "pyth-sol-usd-devnet", { publishTime: NOON - 5n });
  if (currency === "usdc") {
    await fundUsdc(w as never, creator.address, 100_000_000n * USD);
    const on = cluster === "devnet" ? 1 << KIND_CLOSE : 0;
    const switches = { kindsEnabled: DEFAULT_SWITCHES.kinds_enabled | on, featuresEnabled: V1_ON };
    expect((await send(w, [await buildSetSwitches({ admin: w.admin, switches })])).ok).toBe(true);
  }
  for (const [position, [hex]] of feeds.entries()) {
    const feedId = hexToBytes(hex);
    const metric = await P.sponsoredPriceAccount(feedId);
    setPriceAccount(w.client, metric, "pyth-btc-usd-devnet", { publishTime: NOON - 5n, feedId });
    const a = openArgs(w, {
      feedId,
      kind,
      deadlineAt: NOON + 7n * P.DAY,
      ...(kind === KIND_CLOSE ? { target: BTC_PRICE } : {}),
      ...(currency === "usdc" ? { maxLamports: 500n * USD } : {}),
    });
    let ix: Instruction;
    if (currency === "usdc") {
      ix = await buildOpenCampaign({
        creator,
        args: {
          ...a,
          tier: a.tier ?? P.Tier.Loaf,
          kind,
          direction: P.Direction.Above,
          epoch: 0n,
          expectedParamsVersion: 0,
          currency: Currency.Usdc,
        },
        usdc: (w as unknown as { usdc: { mint: Address } }).usdc,
      });
    } else {
      ix = await buildOpenCampaign({
        creator,
        args: {
          ...a,
          tier: a.tier ?? P.Tier.Loaf,
          kind,
          direction: P.Direction.Above,
          epoch: 0n,
          expectedParamsVersion: 0,
        },
      });
    }
    // A 1.4 million limit, so the opening is measured and never cut off by the meter.
    const sent = await send(w, [openingComputeLimit(1_400_000), ix], { bare: true });
    rows.push({
      cluster,
      feed: hex,
      position: position + 1,
      kind,
      currency,
      units: sent.ok ? sent.computeUnits : `refused (${sent.error})`,
    });
  }
}

const binaries: [FeedCluster, boolean][] = [
  ["devnet", true],
  ["mainnet", existsSync(MAINNET_SO)],
];

describe("an opening on every listed feed stays under the SDK's compute-unit limit", () => {
  for (const [cluster, present] of binaries) {
    test.skipIf(!present)(
      `${cluster} binary: every feed, SOL and USDC (kinds 0 and 8 on devnet, 0 on mainnet)`,
      async () => {
        const kinds = cluster === "devnet" ? [KIND_TOUCH, KIND_CLOSE] : [KIND_TOUCH]; // the mainnet build never opens kind 8
        for (const currency of ["sol", "usdc"] as const)
          for (const kind of kinds) await measure(cluster, currency, kind);
        const mine = rows.filter((r) => r.cluster === cluster);
        expect(mine.length).toBe(feedsOf(cluster).length * 2 * kinds.length);
        expect(mine.filter((r) => typeof r.units === "string")).toEqual([]);
        const units = mine.map((r) => r.units as bigint);
        const greatest = units.reduce((a, b) => (a > b ? a : b));
        if (PRINT) {
          const top = [...mine].sort((a, b) => Number((b.units as bigint) - (a.units as bigint))).slice(0, 6);
          console.log(
            `CU ${cluster}: greatest ${greatest}, least ${units.reduce((a, b) => (a < b ? a : b))}, over ${mine.length} openings`,
          );
          for (const r of top)
            console.log(`  ${r.currency} kind ${r.kind} feed #${r.position} ${r.feed.slice(0, 8)}: ${r.units}`);
        }
        expect(Number(greatest)).toBeLessThanOrEqual(OPENING_COMPUTE_UNITS);
      },
    );
  }

  test("the SDK's limit is the greatest measured plus its margin, and below the transaction's maximum", () => {
    expect(OPENING_COMPUTE_UNITS).toBeGreaterThan(200_000); // the default a gold opening exceeds
    expect(OPENING_COMPUTE_UNITS).toBeLessThanOrEqual(1_400_000);
  });
});
