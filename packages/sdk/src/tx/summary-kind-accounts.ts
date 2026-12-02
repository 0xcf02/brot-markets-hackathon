/**
 * Purpose: the accounts an opening's kind passes after the listed ones, as the signed-bytes summary trusts them:
 *          `DbcGraduated`'s pool config, and Sprint 43's `PoolPriceAverage` pool record, token mint and two vaults, all
 *          read-only and first, before the co-creator and a USDC opening's token tail. Moved out of ./summary-usdc.ts.
 * Version: 0.0.2 (Sprint 54: kind 14's config; 0.0.1, Sprint 43: the pool-price kind's four beside the graduation's one)
 * Sprint:  43 (the pool-price kind); 54
 *
 * The program checks that they are the pool's own (`PoolRecordMismatch`, the graduation reader's config check); the
 * question key hashes the pool, which names them, so the summary needs only their count and their read-only role.
 */
import { AccountRole, type Address } from "@solana/kit";

import { Currency, ReaderKind } from "../read/constants";
import { kindAccountCount } from "./builders/opening-accounts";

type Meta = { address: Address; role: AccountRole };
type After = { rest: readonly Meta[]; problem?: undefined } | { problem: string; rest?: undefined };

const ZERO = "11111111111111111111111111111111";
const WHY: Record<number, string> = {
  [ReaderKind.DbcGraduated]: "a graduation opening takes one read-only config after the listed accounts",
  [ReaderKind.DbcGraduatedWithin]: "a graduation-window opening takes one read-only config after the listed accounts",
  [ReaderKind.PoolPriceAverage]:
    "a pool-price opening takes the pool's record, mint and two vaults, read-only, after the listed accounts",
};

/**
 * The accounts after an opening's kind accounts, or why those are not what the kind takes; `extra` itself for any
 * other instruction (`opening` false) or kind. A plain opening (SOL, no co-creator) takes nothing after them.
 */
export function afterKindAccounts(opening: boolean, d: Record<string, any>, extra: readonly Meta[]): After {
  const count = opening ? kindAccountCount(Number(d.kind)) : 0;
  if (count === 0) return { rest: extra };
  const plain = d.currency !== Currency.Usdc && (d.coCreator ?? ZERO) === ZERO;
  const own = extra.slice(0, count).filter((m) => m.role === AccountRole.READONLY);
  if (own.length !== count || (plain && extra.length !== count)) return { problem: WHY[Number(d.kind)] };
  return { rest: extra.slice(count) };
}
