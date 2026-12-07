/**
 * Purpose: question 18 on kind 7, `PoolPriceAverage` (a token's average in a Raydium CPMM pool), on the surfnet, in SOL and USDC, on either
 *          binary (the mainnet build compiles kind 7 and instructions 51 and 52; its init file leaves the kind switched off, so the admin
 *          turns it on, as the audit's switch would). The CAPTURED MAINNET wSOL/FLOAT pool, its record, its token's mint and its vaults are
 *          written at their own addresses (the CPMM program is not on an offline surfnet), the pool's open time and the record's stamps
 *          moved to the surfnet's clock. Two days long (entries close 12 hours before, above the kind's 6-hour floor), opened at twice the pool's spot (the gap cap), joined YES and NO, the window copied by
 *          `track_pool_window` as the ring turns (a record of the run's own, one entry every 120 s, rewritten each 60 entries, the
 *          clock moved past each), resolved by the median: YES in SOL (the window at the target itself), NO in USDC (a unit below it).
 *          Reviewed, paid to the unit, closed, and the window's rent returned by `close_pool_window` to the wallet that tracked it. The LiteSVM reference is
 *          tests/brot/readers-pool.test.ts; the offsets are tests/brot/pool-kit.ts's, from the Rust layouts.
 * Version: 0.1.1 (Sprint 58, lane qw: fixtures resolve from the file, not the cwd; 0.1.0)
 * Sprint:  56 (orchestrator, Q18 at Ronaldo's word of 2026-12-04); 58
 */
import { readFileSync } from "node:fs";

import { address, type Address, type KeyPairSigner } from "@solana/kit";

import { Outcome, poolWindowAddress, ReaderKind, Status } from "@brot/sdk/read";
import * as B from "@brot/sdk/tx";

import { account, expectOk, send } from "../../validator/rpc";
import { newCx, openKind, type Cx, readCampaign, record, resolve, tallyAndFinalize, twoBakers } from "./campaign-flow";
import { contestAndReread } from "./campaign-contest";
import { payAll } from "./campaign-pay";
import { fresh } from "./prices";
import { putFixture } from "./pools";
import type { Scenario } from "./scenarios";
import { fixturePath } from "../../validator/repo-path";
import { check, nowOf, switchOn, travel, wallet, type QWorld } from "./world";

const POOL = address("FJk9sajdc2Q4heRPPu3yLzkmf2ZByZkpiHQLv9e2bn5A");
const RECORD = address("EMunVXua9PdM1zoaj5mJrZBF7Bi4boykVR8oCHm6vWeV");
const MINT = address("Bv1a7cEj5aRnJQhMw4kRQqAFesMSd5LwcDnUzq52BMmr");
const VAULTS = [
  address("2iiPufaSq7r5HAM1xpU7RgDXKLi7mjr3EHa2RT6XZ1YV"),
  address("H5yeZaYgJax2iATAu8WXJMumR5hTTcaqncwZxSdVNqXF"),
];
/** The record (`states/oracle.rs`): the ring at 43, 40 bytes an entry, the cumulative of token 1 at +24, the last update at 4,043. */
const AT = { ring: 43, entry: 40, lastUpdate: 4_043, index: 9, openTime: 373 };
/** Slots 0 to 4 of the kind's parameters: US$50,000, 1,000 bps, 6 hours, 3 days, a 120 s gap cap (pool-kit.ts `PARAMS`). */
const PARAMS = [50_000n, 1_000n, 21_600n, 259_200n, 120n, 0n, 0n, 0n];
const GAP = 120n;
const DAY = 86_400n;
const MASK64 = (1n << 64n) - 1n;
const onGrid = (at: bigint, grid = 300n) => at - (((at % grid) + grid) % grid);
const fixture = (name: string) => new DataView(new Uint8Array(readFileSync(fixturePath(`${name}.bin`))).buffer);

/** The pool's spot price of its token (Q32.32 lamports per atom): the captured vaults less the fees owed (pool-kit.ts `spotOfCaptured`). */
function spotOfCaptured(): bigint {
  const pool = fixture("pool-cpmm-sol-active");
  const fees = (s: number) =>
    pool.getBigUint64(341 + s * 8, true) + pool.getBigUint64(357 + s * 8, true) + pool.getBigUint64(397 + s * 8, true);
  const vault = (s: number) => fixture(`pool-cpmm-sol-active-vault${s}`).getBigUint64(64, true);
  return ((vault(0) - fees(0)) << 32n) / (vault(1) - fees(1));
}

/** The pool opened ten days before `at`, and the captured record moved whole so it ends 5 s before `at`. */
async function writePoolAt(w: QWorld, at: bigint) {
  await putFixture(w, "pool-cpmm-sol-active", { mutate: (_d, v) => v.setBigUint64(AT.openTime, at - 10n * DAY, true) });
  await putFixture(w, "pool-cpmm-sol-active-record", {
    mutate: (_d, v) => {
      const shift = at - 5n - v.getBigUint64(AT.lastUpdate, true);
      for (let i = 0; i < 100; i++) {
        const stamp = v.getBigUint64(AT.ring + i * AT.entry, true);
        if (stamp !== 0n) v.setBigUint64(AT.ring + i * AT.entry, stamp + shift, true);
      }
      v.setBigUint64(AT.lastUpdate, at - 5n, true);
    },
  });
  for (const name of ["pool-cpmm-sol-active-base", "pool-cpmm-sol-active-vault0", "pool-cpmm-sol-active-vault1"])
    await putFixture(w, name);
}

/** A ring of the run's own: `stamps` (at most 100, oldest first) with their cumulatives, the newest at the record's index. */
const writeRing = (w: QWorld, stamps: bigint[], cumulatives: bigint[]) =>
  putFixture(w, "pool-cpmm-sol-active-record", {
    mutate: (data, v) => {
      data.fill(0, AT.ring, AT.ring + 100 * AT.entry);
      v.setUint16(AT.index, stamps.length - 1, true);
      stamps.forEach((stamp, i) => {
        v.setBigUint64(AT.ring + i * AT.entry, stamp, true);
        v.setBigUint64(AT.ring + i * AT.entry + 24, cumulatives[i]! & MASK64, true);
        v.setBigUint64(AT.ring + i * AT.entry + 32, cumulatives[i]! >> 64n, true);
      });
      v.setBigUint64(AT.lastUpdate, stamps[stamps.length - 1]!, true);
    },
  });

/** The window copied as the keeper would: a constant `price` from 60 s before entries close to an entry past the deadline, tracked in passes. */
async function trackWindow(cx: Cx, tracker: KeyPairSigner, campaign: Address, price: bigint) {
  const c = await readCampaign(cx, campaign);
  const stamps: bigint[] = [];
  // From before entries close to the first entry past the deadline: the window's last edge is the deadline itself.
  for (let t = c.entriesCloseAt - 60n; t <= c.deadlineAt + GAP; t += GAP) stamps.push(t);
  const cumulatives = stamps.map((t) => price * (t - stamps[0]!));
  let passes = 0;
  for (let from = 0; from < stamps.length; from += 60) {
    const part = stamps.slice(from, from + 100);
    await travel(cx.w, { timestamp: part[part.length - 1]! + 1n });
    await writeRing(cx.w, part, cumulatives.slice(from, from + 100));
    const ix = await B.buildTrackPoolWindow({ payer: tracker, campaign, pool: POOL, record: RECORD });
    expectOk(await send(cx.w.rpc, tracker, [ix]), `question 18: track_pool_window, pass ${++passes}`);
    if (from + part.length >= stamps.length) break; // the window's last entry is in: a pass more would not move the clock
  }
  return passes;
}

async function q18(w: QWorld, usdc: boolean) {
  await switchOn(w, "kind 7", { features: usdc ? 256 : 0, kinds: [ReaderKind.PoolPriceAverage] });
  expectOk(
    await send(w.rpc, w.admin, [await B.buildSetKindParams({ admin: w.admin, kindParams: { slots: PARAMS } })]),
    "question 18: the kind's parameters",
  );
  await fresh(w);
  await writePoolAt(w, await nowOf(w));
  const cx = await newCx(w, usdc);
  const target = spotOfCaptured() * 2n;
  const opening = await openKind(
    cx,
    { kind: ReaderKind.PoolPriceAverage, metric: POOL, target, deadlineAt: onGrid((await nowOf(w)) + 2n * DAY) },
    "question 18",
    { poolAccounts: [RECORD, MINT, VAULTS[0], VAULTS[1]] },
  );
  expectOk(await opening.send(), "question 18: the opening");
  const bakers = await twoBakers(cx, opening.campaign, POOL);
  // The window's rent is paid by a wallet of its own and counted as owed back to it (./campaign-pay.ts closes the window after the campaign).
  const tracker = await wallet(w, 1n);
  const parties = [opening.creator.address, ...bakers.map((b) => b.address), tracker.address];
  record(cx, "question 18", opening.campaign, parties);
  const yes = !usdc;
  const passes = await trackWindow(cx, tracker, opening.campaign, yes ? target : target - 1n);
  const window = await poolWindowAddress(opening.campaign);
  expectOk(await resolve(cx, opening.campaign, POOL, window), "question 18: resolve_campaign by the window");
  const c = await readCampaign(cx, opening.campaign);
  const want = yes ? Outcome.Yes : Outcome.No;
  check(c.status === Status.InReview && c.outcome === want, `question 18: ${yes ? "YES" : "NO"} by the median`);
  check(c.observedValue === (yes ? target : target - 1n), "question 18: the observed value is the window's median");
  if (usdc) await tallyAndFinalize(cx);
  else await contestAndReread(cx, opening.campaign, POOL, [], { stage: 1, proof: async () => window }); // re-read by the window
  const paid = await payAll(cx, { outcome: yes ? "Yes" : "No" });
  check((await account(w.rpc, window)) === null, "question 18: the window is closed, its rent back to the tracker");
  return `${yes ? "YES" : "NO"} by the median over ${passes} tracks; ${paid.parties} wallets paid as owed; the window closed`;
}

export const poolRuns: Record<string, Scenario> = { "18": q18 };
