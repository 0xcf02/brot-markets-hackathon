/**
 * Purpose: the zod schema of an opening's input (TP Appendix B, written here as Sprint 05 must), shared by
 *          the SDK, the site, the app and the preview: what a creator may choose, per kind, as JSON-safe
 *          strings, and its conversion to the SDK's `OpenArgs`. No field carries text (D-j); the fees,
 *          the share, the price and the template are the program's, never the input's.
 * Version: 0.2.1 (Sprint 43: the pool-price kind's pool, direction and Q32.32 target; 0.2.0, Sprint 24: the tier in
 *          place of the US$; 0.1.1, the sixth kind's pool and threshold)
 * Sprint:  05 (SDK); the read API's schemas join in Sprint 08; 24; 43
 *
 * Its own entry point, `@brot/sdk/schemas`, so `read` and `tx` stay free of zod: zod 4's ESM build uses
 * `export * as`, which React Native 0.87.1's Babel preset does not transform (Expo's preset does, through
 * `@babel/plugin-transform-export-namespace-from`; knowledge-base/tecnologia/sdk-react-native.md).
 *
 * Departs from the sketch in one place, as the program does: every kind passes `deadlineAt`, the epoch
 * kinds too (row 5 holds for every kind; Sprint 03). Amounts and ids are decimal strings, so no JSON
 * number loses precision. Range checks beyond the types are the program's rules, mirrored by
 * `validateOpenCampaign`, not repeated here. A `DbcGraduated` input has no target: the program takes only
 * the curve's own threshold, which the caller reads from the pool's config and hands to `toOpenArgs`.
 */
import { address } from "@solana/kit";
import { z } from "zod";

import { hexToBytes } from "../read/bytes";
import { Direction, ReaderKind, Tier } from "../read/constants";
import { I128_MAX, I128_MIN, I64_MAX, U64_MAX } from "../read/math/integers";
import type { OpenArgs } from "../read/validate/open-rules";

const integer = (min: bigint, max: bigint) =>
  z
    .string()
    .regex(/^-?\d+$/)
    .refine((v) => BigInt(v) >= min && BigInt(v) <= max, "out of range");
const U64String = integer(0n, U64_MAX);
const I128String = integer(I128_MIN, I128_MAX);
const UnixSeconds = integer(0n, I64_MAX);
const Base58 = z.string().refine((v) => {
  try {
    address(v);
    return true;
  } catch {
    return false;
  }
}, "not a base58 address");
const Hex32 = z.string().regex(/^[0-9a-f]{64}$/);

export const OpenCampaignParams = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("PriceTouch"),
      feedId: Hex32,
      direction: z.enum(["above", "below"]),
      target: I128String,
      deadlineAt: UnixSeconds,
    })
    .strict(),
  /** Catalogue V3 (devnet only): Pyth's first price at or after the deadline, at or above (or below) the target. */
  z
    .object({
      kind: z.literal("PriceAtClose"),
      feedId: Hex32,
      direction: z.enum(["above", "below"]),
      target: I128String,
      deadlineAt: UnixSeconds,
    })
    .strict(),
  z.object({ kind: z.literal("SupplyAtMost"), mint: Base58, target: I128String, deadlineAt: UnixSeconds }).strict(),
  z
    .object({ kind: z.literal("DammV2LockedAtLeast"), pool: Base58, target: I128String, deadlineAt: UnixSeconds })
    .strict(),
  z
    .object({
      kind: z.literal("StakePoolTvlAtLeast"),
      pool: Base58,
      target: I128String,
      epoch: U64String,
      deadlineAt: UnixSeconds,
    })
    .strict(),
  z
    .object({
      kind: z.literal("StakeAtLeast"),
      voteAccount: Base58,
      target: I128String,
      epoch: U64String,
      deadlineAt: UnixSeconds,
    })
    .strict(),
  z.object({ kind: z.literal("DbcGraduated"), pool: Base58, deadlineAt: UnixSeconds }).strict(),
  /** The check-in mirror (devnet only): the record, the end of the day asked about, a count of people. */
  z.object({ kind: z.literal("CheckinMirror"), record: Base58, target: I128String, deadlineAt: UnixSeconds }).strict(),
  /**
   * Sprint 43 (devnet only): a token's average price in its Raydium CPMM pool, at or above (or below) a target in the
   * pool record's own units, Q32.32 quote atoms per token atom, never negative.
   */
  z
    .object({
      kind: z.literal("PoolPriceAverage"),
      pool: Base58,
      direction: z.enum(["above", "below"]),
      target: integer(0n, I128_MAX),
      deadlineAt: UnixSeconds,
    })
    .strict(),
]);

export const OpenCampaignInput = z
  .object({
    /** Drawn once by the client and saved before signing: the retry guard (T17). */
    id: U64String,
    params: OpenCampaignParams,
    /** The tier paid at its exact price (V5-PROGRAM-SPEC section 5.1); absent for a team key's free opening (P-3). */
    tier: z.enum(["Loaf", "Batch", "Bakery"]).optional(),
    /** The bound the creator signs (T25); absent when nothing is paid. */
    maxLamports: U64String.optional(),
  })
  .strict();

export type OpenCampaignInput = z.infer<typeof OpenCampaignInput>;

/**
 * A parsed input as the SDK's `OpenArgs` and the metric account it names (the price kind's is derived).
 * `curveThreshold`: `DbcGraduated` only, the `migration_quote_threshold` of the pool's config, its target.
 */
export function toOpenArgs(input: OpenCampaignInput, expectedParamsVersion: number, curveThreshold?: bigint) {
  const p = input.params;
  const metricAccount =
    p.kind === "SupplyAtMost"
      ? p.mint
      : p.kind === "DammV2LockedAtLeast" ||
          p.kind === "StakePoolTvlAtLeast" ||
          p.kind === "DbcGraduated" ||
          p.kind === "PoolPriceAverage"
        ? p.pool
        : p.kind === "StakeAtLeast"
          ? p.voteAccount
          : p.kind === "CheckinMirror"
            ? p.record
            : null;
  if (p.kind === "DbcGraduated" && curveThreshold === undefined) {
    throw new RangeError("DbcGraduated takes the curve's threshold as its target");
  }
  const args: OpenArgs = {
    id: BigInt(input.id),
    tier: input.tier === undefined ? Tier.None : Tier[input.tier],
    kind: ReaderKind[p.kind],
    direction: "direction" in p && p.direction === "below" ? Direction.Below : Direction.Above,
    feedId: p.kind === "PriceTouch" || p.kind === "PriceAtClose" ? hexToBytes(p.feedId) : new Uint8Array(32),
    target: p.kind === "DbcGraduated" ? (curveThreshold as bigint) : BigInt(p.target),
    deadlineAt: BigInt(p.deadlineAt),
    maxLamports: BigInt(input.maxLamports ?? "0"),
    epoch: "epoch" in p ? BigInt(p.epoch) : 0n,
    expectedParamsVersion,
  };
  return { args, metricAccount: metricAccount === null ? null : address(metricAccount) };
}
