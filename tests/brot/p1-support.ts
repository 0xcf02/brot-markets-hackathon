/**
 * Purpose: what P-1's and P-1c's LiteSVM tests share (QUESTION-FORMATS-SPEC 1.0.2 section 7.10): a roles world with
 *          kind 8 switched on for every origin, a KOL's credits and the formats section unset or set with P-1's
 *          switch; the byte's offset; gold's feed and sponsored account; and the clock moved to a named UTC moment with
 *          every price the opening reads published 5 s before it.
 * Version: 0.1.0
 * Sprint:  45 (P-1, P-1c)
 */
import type { Address } from "@solana/kit";

import { DEFAULT_LIMITS, DEFAULT_SWITCHES } from "./config-defaults";
import { readConfig } from "./flows";
import { defaultFormats } from "./formats-kit";
import { grant, rolesWorld, type RolesWorld } from "./free-openings";
import * as I from "./instructions";
import * as P from "./program";
import { expectOk, send, setPriceAccount, setTime } from "./setup";

/** P-1's byte: the first of `Campaign`'s reserve. */
export const P1_BYTE = 765;
/** `Metal.XAU/USD`, the one windowed feed on the devnet list (gold: Monday to Friday, [00:00, 20:00) UTC). */
export const XAU_FEED_ID = P.hex("765d2ba906dbc32ca17cc11f5310a89e9ee1f6420508c63861f2f8ba4ee34bb2");
export const xauAccount = (): Promise<Address> => P.sponsoredPriceAccount(XAU_FEED_ID);

/** Monday 2026-11-16 00:00:00 UTC. */
export const MONDAY = 1_794_787_200n;
/** `day` days after `MONDAY` (negative before it), at `h:m:s` UTC. */
export const utc = (day: number, h: number, m = 0, s = 0) =>
  MONDAY + BigInt(day) * P.DAY + BigInt(h * 3_600 + m * 60 + s);

export type P1Switch = "unset" | 0 | 1;

/** The roles world with kind 8 on for every origin, a KOL holding Loaf credits, and the formats section as `on` says. */
export async function p1World(on: P1Switch): Promise<RolesWorld> {
  const w = await rolesWorld();
  const kinds = DEFAULT_SWITCHES.kinds_enabled | (1 << P.ReaderKind.PriceAtClose);
  expectOk(await send(w, [await I.setSwitchesIx(w.admin, { ...DEFAULT_SWITCHES, kinds_enabled: kinds })]));
  const house = DEFAULT_LIMITS.house_kinds | (1 << P.ReaderKind.PriceAtClose);
  expectOk(await send(w, [await I.setLimitsIx(w.admin, { ...DEFAULT_LIMITS, house_kinds: house })]));
  if (on !== "unset") {
    const section = { ...defaultFormats(), price_failure_house: on === 1 };
    expectOk(await send(w, [await I.setFormatsIx(w.admin, section)]));
  }
  expectOk(await grant(w, w.authority, w.kol.address, { loaf: 10 }));
  return w;
}

/** The creation rules' version an opening signs: the config's own now. */
export const version = async (w: RolesWorld) => Number((await readConfig(w)).params_version);

/** The clock at `t`, SOL/USD, BTC/USD and gold (the captured BTC/USD update under gold's id) published at `t − 5`. */
export async function clockAt(w: RolesWorld, t: bigint) {
  setTime(w.client, t);
  const publishTime = t - 5n;
  setPriceAccount(w.client, P.SOL_USD_ACCOUNT, "pyth-sol-usd-devnet", { publishTime });
  setPriceAccount(w.client, P.BTC_USD_ACCOUNT, "pyth-btc-usd-devnet", { publishTime });
  setPriceAccount(w.client, await xauAccount(), "pyth-btc-usd-devnet", { publishTime, feedId: XAU_FEED_ID });
}
