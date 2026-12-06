/**
 * Purpose: the compute units of an opening on EVERY listed feed, on both binaries (Sprint 56, item 10 [FD 2026-12-04, "SDK pede limite + 57"]):
 *          Before Sprint 57's A3, `require_listed` (feeds.rs) decoded the compiled list's hex entries one by one, so an opening's cost grew with the
 *          feed's place in the list (Surfpool measured SOL, the fourth entry, at 35,873 units, JitoSOL, the 28th, at 112,566, and gold, the 63rd
 *          and last, over the transaction's default 200,000); since A3 the list is compile-time bytes and a binary search, and the cost is flat
 *          (the greatest, 45,010 on mainnet, stays under 100,000). The three instructions that run it (`flow::asked`: `user_open_campaign`, `user_open_with_credit` and
 *          `house_open_campaign`) each open every listed feed as a price campaign, in SOL and in USDC, on the devnet binary (`target/deploy`,
 *          devnet's 18 feeds, kinds 0 and 8) and, when `target/mainnet/brot_markets.so` is built (`cargo build-sbf --no-default-features
 *          --features mainnet`), on the mainnet binary (its 64, kind 0: the build never opens kind 8), under a 1.4 million limit so none fails on
 *          the meter; the greatest of them must stay under the SDK's `OPENING_COMPUTE_UNITS`, which the paid opening (`prepareOpenCampaign`), the
 *          credit opening (`prepareCreditOpening`), the keeper's landing and the team's scripts ask for. The table prints with BROT_CU_PRINT=1.
 *          Needs target/deploy/brot_markets.so.
 * Version: 0.3.0 (Sprint 57's A3: the greatest of every binary held under 100,000 units; 0.2.0, the fix round of the whole-family reviews: the credit and the house opening measured too)
 * Sprint:  56 (lane qc); 57 (lane qp)
 */
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { lamports, type Address, type Instruction } from "@solana/kit";

import { Currency, feedsOf, hexToBytes, type FeedCluster } from "@brot/sdk/read";
import {
  buildHouseOpenCampaign,
  buildOpenCampaign,
  buildOpenWithCredit,
  buildSetSwitches,
  OPENING_COMPUTE_UNITS,
  openingComputeLimit,
} from "@brot/sdk/tx";

import { BTC_PRICE } from "./flows";
import { DEFAULT_LIMITS, DEFAULT_SWITCHES } from "./config-defaults";
import { grant, readCredits } from "./free-openings";
import * as I from "./instructions";
import { openArgs, openingWorld } from "./opening";
import { p1World, utc } from "./p1-support";
import * as P from "./program";
import { setPriceAccount, send, setTime } from "./setup";
import { withProgram } from "./setup-program";
import { fundUsdc, USD, usdcWorld, V1_ON } from "./usdc-support";

const MAINNET_SO = "target/mainnet/brot_markets.so";
const PRINT = process.env.BROT_CU_PRINT === "1";
const [KIND_TOUCH, KIND_CLOSE] = [P.ReaderKind.PriceTouch, P.ReaderKind.PriceAtClose];

type Origin = "paid" | "credit" | "house";
type Row = {
  cluster: FeedCluster;
  origin: Origin;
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

/** The world an opening of `origin` in `currency` runs in: the free openings need the roles and the credits, the USDC ones the mint. */
async function worldOf(cluster: FeedCluster, origin: Origin, currency: "sol" | "usdc", kind: number) {
  // The mainnet build refuses kind 8 (`PRICE_AT_CLOSE_OPENS`) and a credits authority's grant (its admin grants), so its SOL paid world is the plain one.
  const plain = () => (cluster === "devnet" ? p1World("unset") : openingWorld());
  const w = await inWorld(cluster, async () => (currency === "sol" && origin === "paid" ? plain() : usdcWorld()));
  if (currency === "usdc" || origin !== "paid") {
    const on = cluster === "devnet" ? 1 << KIND_CLOSE : 0;
    const switches = { kindsEnabled: DEFAULT_SWITCHES.kinds_enabled | on, featuresEnabled: V1_ON };
    expect((await send(w, [await buildSetSwitches({ admin: w.admin, switches })])).ok).toBe(true);
    if (kind === KIND_CLOSE) {
      const houseKinds = DEFAULT_LIMITS.house_kinds | (1 << KIND_CLOSE);
      expect((await send(w, [await I.setLimitsIx(w.admin, { ...DEFAULT_LIMITS, house_kinds: houseKinds })])).ok).toBe(
        true,
      );
    }
  }
  return w;
}

async function measure(cluster: FeedCluster, origin: Origin, currency: "sol" | "usdc", kind: number) {
  const w = (await worldOf(cluster, origin, currency, kind)) as Awaited<ReturnType<typeof usdcWorld>>;
  setTime(w.client, NOON);
  const [creator, feeds] = [w.creator, feedsOf(cluster)];
  w.client.svm.airdrop(creator.address, lamports(1_000_000n * P.SOL));
  setPriceAccount(w.client, P.SOL_USD_ACCOUNT, "pyth-sol-usd-devnet", { publishTime: NOON - 5n });
  if (currency === "usdc") await fundUsdc(w, creator.address, 100_000_000n * USD);
  for (const [position, [hex]] of feeds.entries()) {
    const feedId = hexToBytes(hex);
    const metric = await P.sponsoredPriceAccount(feedId);
    setPriceAccount(w.client, metric, "pyth-btc-usd-devnet", { publishTime: NOON - 5n, feedId });
    const a = openArgs(w, {
      feedId,
      kind,
      deadlineAt: NOON + 7n * P.DAY,
      ...(kind === KIND_CLOSE ? { target: BTC_PRICE } : {}),
      ...(currency === "usdc" && origin === "paid" ? { maxLamports: 500n * USD } : {}),
    });
    const args = {
      ...a,
      tier: a.tier ?? P.Tier.Loaf,
      kind,
      direction: P.Direction.Above,
      epoch: 0n,
      expectedParamsVersion: 0,
      ...(currency === "usdc" ? { currency: Currency.Usdc } : {}),
    };
    const usdc = currency === "usdc" ? { mint: (w.usdc as { mint: Address }).mint } : undefined;
    let ix: Instruction;
    if (origin === "paid") ix = await buildOpenCampaign({ creator, args, usdc });
    else if (origin === "house") ix = await buildHouseOpenCampaign({ opener: w.opener, args, usdc });
    else {
      // The admin grants (the mainnet build lets no other key); one Loaf credit, at the record's own revision, for each opening.
      const revision = Number((await readCredits(w, creator.address))?.revision ?? 0);
      expect((await grant(w, w.admin, creator.address, { loaf: 1, batch: 0, expectedRevision: revision })).ok).toBe(
        true,
      );
      ix = await buildOpenWithCredit({ creator, args: { ...args, tier: P.Tier.Loaf }, usdc });
    }
    // A 1.4 million limit, so the opening is measured and never cut off by the meter.
    const sent = await send(w, [openingComputeLimit(1_400_000), ix], { bare: true });
    const units = sent.ok ? sent.computeUnits : `refused (${sent.error})`;
    rows.push({ cluster, origin, feed: hex, position: position + 1, kind, currency, units });
  }
}

const binaries: [FeedCluster, boolean][] = [
  ["devnet", true],
  ["mainnet", existsSync(MAINNET_SO)],
];

describe("an opening on every listed feed stays under the SDK's compute-unit limit", () => {
  for (const [cluster, present] of binaries) {
    test.skipIf(!present)(
      `${cluster} binary: every feed, SOL and USDC, paid, credit and house (kinds 0 and 8 on devnet, 0 on mainnet)`,
      async () => {
        const kinds = cluster === "devnet" ? [KIND_TOUCH, KIND_CLOSE] : [KIND_TOUCH]; // the mainnet build never opens kind 8
        for (const origin of ["paid", "credit", "house"] as const)
          for (const currency of ["sol", "usdc"] as const)
            for (const kind of kinds) await measure(cluster, origin, currency, kind);
        const mine = rows.filter((r) => r.cluster === cluster);
        expect(mine.length).toBe(feedsOf(cluster).length * 3 * 2 * kinds.length);
        expect(mine.filter((r) => typeof r.units === "string")).toEqual([]);
        const units = mine.map((r) => r.units as bigint);
        const greatest = units.reduce((a, b) => (a > b ? a : b));
        if (PRINT) {
          const top = [...mine].sort((a, b) => Number((b.units as bigint) - (a.units as bigint))).slice(0, 6);
          console.log(
            `CU ${cluster}: greatest ${greatest}, least ${units.reduce((a, b) => (a < b ? a : b))}, over ${mine.length} openings`,
          );
          for (const o of ["paid", "credit", "house"] as const) {
            const of = mine.filter((r) => r.origin === o).map((r) => r.units as bigint);
            console.log(
              `  ${o}: greatest ${of.reduce((a, b) => (a > b ? a : b))}, least ${of.reduce((a, b) => (a < b ? a : b))}`,
            );
          }
          for (const r of top)
            console.log(
              `  ${r.origin} ${r.currency} kind ${r.kind} feed #${r.position} ${r.feed.slice(0, 8)}: ${r.units}`,
            );
        }
        expect(Number(greatest)).toBeLessThanOrEqual(OPENING_COMPUTE_UNITS);
        // Sprint 57's A3 (compile-time lists, binary search): measured 2026-12-05, devnet greatest 40,882 and mainnet 45,010, against 91,350 and 237,041
        // before. No opening on either binary is allowed back above half the transaction's default 200,000: a late feed no longer costs more.
        expect(Number(greatest)).toBeLessThan(100_000);
      },
      600_000,
    );
  }

  test("the SDK's limit is the greatest measured plus its margin, and below the transaction's maximum", () => {
    expect(OPENING_COMPUTE_UNITS).toBeGreaterThan(200_000); // the limit keeps its margin above the default 200,000, though no opening needs it since A3 (greatest 45,010)
    expect(OPENING_COMPUTE_UNITS).toBeLessThanOrEqual(1_400_000);
  });
});
