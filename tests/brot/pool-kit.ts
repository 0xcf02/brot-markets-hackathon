/**
 * Purpose: the pool-price kind's world in LiteSVM (Sprint 43): the captured wSOL/FLOAT Raydium CPMM pool, its record,
 *          its token's mint and its vaults written at their mainnet addresses, the record's stamps and the pool's
 *          open time moved to the world's clock (the cumulatives untouched), the kind switched on with its five
 *          parameters, and a record of the kit's own (constant price, an entry every `step` seconds) for the window.
 *          Written by hand from the Rust layouts (programs/brot-markets/src/readers/pool_price/), never from the SDK.
 * Version: 0.1.0
 * Sprint:  43 (the pool-price kind). Needs the SBF build.
 */
import { address, type Address } from "@solana/kit";

import { DEFAULT_SWITCHES } from "./config-defaults";
import * as I from "./instructions";
import { openingWorld, type OpeningWorld } from "./opening";
import * as P from "./program";
import { fixtureBytes, setFixture } from "./readers";
import { expectOk, now, send } from "./setup";

export const KIND = P.ReaderKind.PoolPriceAverage;
export const POOL = address("FJk9sajdc2Q4heRPPu3yLzkmf2ZByZkpiHQLv9e2bn5A");
export const RECORD = address("EMunVXua9PdM1zoaj5mJrZBF7Bi4boykVR8oCHm6vWeV");
export const MINT = address("Bv1a7cEj5aRnJQhMw4kRQqAFesMSd5LwcDnUzq52BMmr");
export const VAULTS = [
  address("2iiPufaSq7r5HAM1xpU7RgDXKLi7mjr3EHa2RT6XZ1YV"),
  address("H5yeZaYgJax2iATAu8WXJMumR5hTTcaqncwZxSdVNqXF"),
] as const;
export const POOL_ACCOUNTS: Address[] = [RECORD, MINT, ...VAULTS];
/** The record's layout (`states/oracle.rs`): the ring at 43, 40 bytes an entry, the last update at 4,043. */
const RING_AT = 43;
const ENTRY = 40;
const LAST_UPDATE_AT = 4_043;
const OPEN_TIME_AT = 373;
const STATUS_AT = 329;
/** Slots 0 to 4: US$50,000, 1,000 bps, 6 hours, 3 days, a 120 s gap cap. */
export const PARAMS = [50_000n, 1_000n, 21_600n, 259_200n, 120n, 0n, 0n, 0n];
export const GAP = 120n;

/** The pool, moved so it opened ten days before `at`, its swaps disabled when `disabled`. */
export function writePool(w: OpeningWorld, at: bigint, disabled = false) {
  setFixture(w.client, "pool-cpmm-sol-active", {
    mutate: (data, view) => {
      view.setBigUint64(OPEN_TIME_AT, at - 10n * P.DAY, true);
      if (disabled) data[STATUS_AT] |= 0b100;
    },
  });
}

/** The captured record with every stamp and its last update moved by the same amount, so it ends 5 s before `at`. */
export function writeCapturedRecord(w: OpeningWorld, at: bigint) {
  setFixture(w.client, "pool-cpmm-sol-active-record", {
    mutate: (_, view) => {
      const shift = at - 5n - view.getBigUint64(LAST_UPDATE_AT, true);
      for (let i = 0; i < 100; i++) {
        const stamp = view.getBigUint64(RING_AT + i * ENTRY, true);
        if (stamp !== 0n) view.setBigUint64(RING_AT + i * ENTRY, stamp + shift, true);
      }
      view.setBigUint64(LAST_UPDATE_AT, at - 5n, true);
    },
  });
}

/**
 * A record of the kit's own: up to 100 entries, oldest at index 0, the newest at `observation_index`; the token
 * (token 1 of this pool) at `price` per second, its cumulative from `base`; the last update at the newest stamp.
 */
export function writeRecord(w: OpeningWorld, stamps: bigint[], price: bigint, base = 0n) {
  if (stamps.length > 100) throw new Error("a ring holds 100 entries");
  setFixture(w.client, "pool-cpmm-sol-active-record", {
    mutate: (data, view) => {
      data.fill(0, RING_AT, RING_AT + 100 * ENTRY);
      view.setUint16(9, stamps.length - 1, true);
      stamps.forEach((stamp, i) => {
        const cumulative = (base + price * (stamp - stamps[0])) & ((1n << 128n) - 1n);
        view.setBigUint64(RING_AT + i * ENTRY, stamp, true);
        view.setBigUint64(RING_AT + i * ENTRY + 24, cumulative & ((1n << 64n) - 1n), true);
        view.setBigUint64(RING_AT + i * ENTRY + 32, cumulative >> 64n, true);
      });
      view.setBigUint64(LAST_UPDATE_AT, stamps[stamps.length - 1], true);
    },
  });
}

/** The pool's spot price of its token (Q32.32 lamports per atom), from the captured vaults less the fees owed. */
export function spotOfCaptured(): bigint {
  const view = new DataView(fixtureBytes("pool-cpmm-sol-active").buffer);
  const fees = (side: number) =>
    view.getBigUint64(341 + side * 8, true) +
    view.getBigUint64(357 + side * 8, true) +
    view.getBigUint64(397 + side * 8, true);
  const vault = (name: string) => new DataView(fixtureBytes(name).buffer).getBigUint64(64, true);
  const quote = vault("pool-cpmm-sol-active-vault0") - fees(0);
  const base = vault("pool-cpmm-sol-active-vault1") - fees(1);
  return (quote << 32n) / base;
}

/** The opening world with the pool's accounts at the clock, the kind switched on and its parameters set. */
export async function poolWorld(): Promise<OpeningWorld> {
  const w = await openingWorld();
  const at = now(w.client);
  writePool(w, at);
  writeCapturedRecord(w, at);
  setFixture(w.client, "pool-cpmm-sol-active-base");
  for (const name of ["pool-cpmm-sol-active-vault0", "pool-cpmm-sol-active-vault1"]) setFixture(w.client, name);
  const switches = { ...DEFAULT_SWITCHES, kinds_enabled: DEFAULT_SWITCHES.kinds_enabled | (1 << KIND) };
  expectOk(await send(w, [await I.setSwitchesIx(w.admin, switches)]));
  expectOk(await send(w, [await I.setKindParamsIx(w.admin, { slots: PARAMS })]));
  return w;
}
