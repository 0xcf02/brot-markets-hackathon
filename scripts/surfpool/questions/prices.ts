/**
 * Purpose: the Pyth accounts of a question run (Sprint 56, lane qp), written on the offline surfnet from the captured
 *          bytes in tests/fixtures (never edited): a feed's sponsored account (what an opening, a join and a race read),
 *          kept fresh at the surfnet's clock, and a price PROOF at a fresh address, as anyone can post one through the
 *          receiver (a record's K8 proof: `publish_time` just after the minute it proves, `prev_publish_time` before it).
 *          Every feed without a capture of its own wears BTC/USD's under its own feed id, as the LiteSVM kit does.
 * Version: 0.2.0 (Sprint 58, lane qw: the tracked feeds are per world)
 * Sprint:  56 (lane qp, Part A); 58
 */
import { readFileSync } from "node:fs";

import { generateKeyPairSigner, type Address } from "@solana/kit";

import { DEVNET_FEEDS, MAINNET_FEEDS } from "@brot/sdk/read";

import * as P from "../../../tests/brot/program";
import { clock, rentFor } from "../../validator/rpc";
import { setAccount } from "../../validator/surfnet";
import { fixturePath } from "../../validator/repo-path";
import type { QWorld } from "./world";

/** `PriceUpdateV2`'s fields the program reads (tests/brot/setup.ts PRICE_OFFSETS). */
const AT = { feedId: 41, price: 73, conf: 81, exponent: 89, publishTime: 93, prevPublishTime: 101, postedSlot: 125 };
const FAR_SLOT = 1n << 60n;
export const E8 = 100_000_000n;

/** The fixtures: BTC, SOL and ETH on captured MAINNET bytes (the founder's order of 2026-12-04); every other feed wears BTC's. */
const FIXTURE: Record<string, string> = {
  BTC: "pyth-btc-usd-mainnet",
  SOL: "pyth-sol-usd-mainnet",
  ETH: "pyth-eth-usd-mainnet",
  WIF: "pyth-wif-usd-mainnet",
  BONK: "pyth-bonk-usd-mainnet",
};
const captured = (name: string) =>
  new DataView(new Uint8Array(readFileSync(fixturePath(`${name}.bin`))).buffer).getBigInt64(AT.price, true);
/** The prices the captures hold (exponent -8); a borrowed feed holds BTC's. */
const CAPTURED: Record<string, bigint> = Object.fromEntries(
  Object.entries(FIXTURE).map(([symbol, name]) => [symbol, captured(name)]),
);
/** A feed with no capture of its own holds BTC's price, as its bytes do. */
export const LIVE = new Proxy(CAPTURED, { get: (all, symbol: string) => all[symbol] ?? all.BTC }) as Record<
  string,
  bigint
>;

/** A feed's index in the list of the binary under test (QP_BINARY), its id in hex and its sponsored account. */
export function feedOf(symbol: string) {
  const list = process.env.QP_BINARY === "mainnet" ? MAINNET_FEEDS : DEVNET_FEEDS;
  const index = list.findIndex(([, s]) => s === `Crypto.${symbol}/USD` || s === `Metal.${symbol}/USD`);
  if (index < 0) throw new Error(`${symbol} is not on the feed list of this build`);
  return { symbol, index, hex: list[index]![0] };
}
export const sponsoredOf = (symbol: string): Promise<Address> =>
  P.sponsoredPriceAccount(Uint8Array.from(Buffer.from(feedOf(symbol).hex, "hex")));

export type PriceAt = { price?: bigint; publishTime?: bigint; prev?: bigint; conf?: bigint };

function bytesOf(symbol: string, at: PriceAt) {
  const own = FIXTURE[symbol];
  const data = new Uint8Array(readFileSync(fixturePath(`${own ?? FIXTURE.BTC!}.bin`)));
  if (!own) data.set(Buffer.from(feedOf(symbol).hex, "hex"), AT.feedId);
  const view = new DataView(data.buffer);
  if (at.price !== undefined) view.setBigInt64(AT.price, at.price, true);
  if (at.conf !== undefined) view.setBigUint64(AT.conf, at.conf, true);
  view.setBigInt64(AT.publishTime, at.publishTime!, true);
  if (at.prev !== undefined) view.setBigInt64(AT.prevPublishTime, at.prev, true);
  view.setBigUint64(AT.postedSlot, FAR_SLOT, true);
  return data;
}

/** `symbol`'s sponsored account, fresh at the surfnet's clock (or at `at.publishTime`), at `at.price` or the capture's. */
export async function writeSponsored(w: QWorld, symbol: string, at: PriceAt = {}) {
  const publishTime = at.publishTime ?? (await clock(w.rpc)).unixTimestamp - 2n;
  const data = bytesOf(symbol, { ...at, publishTime });
  await setAccount(w.rpc, await sponsoredOf(symbol), {
    lamports: await rentFor(w.rpc, 134),
    data,
    owner: P.PYTH_RECEIVER_ID,
  });
}

/**
 * The feeds a question reads, PER WORLD (a WeakMap on the world object, so a world that is dropped takes its feeds with it): a feed
 * one question tracked is never stamped into the next question's world (Sprint 58, Sprint 56's F9; before, one module-level map
 * served the whole process). Chosen over a reset in `openWorld` because the map then cannot outlive or cross a world, whoever opens it.
 */
const live = new WeakMap<QWorld, Map<string, bigint | undefined>>();
const feedsOf = (w: QWorld) => live.get(w) ?? live.set(w, new Map()).get(w)!;
export const track = (w: QWorld, symbol: string, price?: bigint) => feedsOf(w).set(symbol, price);
/** The symbols `w` tracks beyond SOL and BTC (for the tests). */
export const tracked = (w: QWorld): string[] => [...feedsOf(w).keys()];
/** Stamps SOL, BTC and each feed `w` tracks again at the clock, at its price. */
export async function fresh(w: QWorld) {
  const feeds = feedsOf(w);
  for (const symbol of ["SOL", "BTC", ...feeds.keys()]) {
    const own = feeds.get(symbol);
    await writeSponsored(w, symbol, own === undefined ? {} : { price: own });
  }
}

/** A price proof at a fresh address: `symbol` at `price`, published at `publishTime` (its previous aggregate a second before). */
export async function postProof(w: QWorld, symbol: string, price: bigint, publishTime: bigint, prev?: bigint) {
  const at = (await generateKeyPairSigner()).address;
  const data = bytesOf(symbol, { price, publishTime, prev: prev ?? publishTime - 1n });
  await setAccount(w.rpc, at, { lamports: await rentFor(w.rpc, 134), data, owner: P.PYTH_RECEIVER_ID });
  return at;
}

/** K8's proof of each `[symbol, price]` for the minute `t`: the first update, `gap` seconds after it (2 s by default). */
export const proofsAt = (w: QWorld, t: bigint, prices: [string, bigint][], gap = 2n) =>
  Promise.all(prices.map(([s, p]) => postProof(w, s, p, t + gap, t - 1n)));

/** The minute a time falls in. */
export const minuteOf = (t: bigint) => t - (((t % 60n) + 60n) % 60n);
