/**
 * Purpose: the one `getProgramAccounts` brot-rpc carries since Sprint 36's fix lane s36f1 (the pre-beta pass's F1;
 *          docs/technical/relay-allowlist.md): the site's two lists (`app/features/campaign-page/v5-reads.ts`), a
 *          campaign's added prizes and a wallet's vouchers, each in exactly the shape the site sends: the program's own
 *          id, encoding base64, commitment `confirmed` (the kit's default), and three filters in this order, the SDK's
 *          `accountFilters` of `prizeSponsor` or `voucher` (the kind's size, then its tag at offset 0) and one 32-byte
 *          `memcmp` at offset 3, where both kinds keep the campaign or the baker (`state/prize_sponsor.rs`,
 *          `state/voucher.rs`). Any other program, kind, filter, order, offset, length, encoding or option
 *          (`dataSlice`, `withContext`, `minContextSlot`) is refused before the upstream sees it. The filter names a
 *          wallet: nothing here logs or keeps it. Since the fix round a list's answer is cached for `LIST_CACHE_MS`
 *          under a key of its kind and its 32-byte key (`listKey`), and list-gate.ts limits the misses. Pure.
 * Version: 0.2.0 (the fix round: commitment `confirmed` only, the cache's key and life)
 * Sprint:  36 (pre-beta verification), fix lane s36f1
 */
import { getBase58Encoder } from "@solana/kit";
import { accountFilters, PROGRAM_ID } from "@brot/sdk/read";

/** The two kinds the site lists, and where each keeps the key it is listed by (after the tag, the version, the bump). */
export const LISTED = { prizeSponsor: 3, voucher: 3 } as const;
export type ListedKind = keyof typeof LISTED;

/** The SDK's filters as they cross the wire: the kit writes its bigints as JSON numbers. */
const wire = (kind: ListedKind): unknown =>
  JSON.parse(JSON.stringify(accountFilters(kind), (_, v) => (typeof v === "bigint" ? Number(v) : v)));
const EXPECTED = Object.fromEntries(Object.keys(LISTED).map((k) => [k, wire(k as ListedKind)])) as Record<
  ListedKind,
  unknown[]
>;

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
/** The same keys, no more and no fewer, so no option rides along inside a filter. */
const keysAre = (x: Record<string, unknown>, keys: readonly string[]) => {
  const own = Object.keys(x);
  return own.length === keys.length && keys.every((k) => Object.hasOwn(x, k));
};

/** Equal JSON values, compared item by item and field by field with exact key sets. */
function same(a: unknown, b: unknown): boolean {
  if (Array.isArray(b)) return Array.isArray(a) && a.length === b.length && b.every((v, i) => same(a[i], v));
  if (isObject(b)) return isObject(a) && keysAre(a, Object.keys(b)) && Object.keys(b).every((k) => same(a[k], b[k]));
  return a === b;
}

/** A base58 string that decodes to exactly 32 bytes; nothing else names a campaign or a wallet. */
function is32Bytes(x: unknown): boolean {
  if (typeof x !== "string" || x.length < 32 || x.length > 44 || !/^[1-9A-HJ-NP-Za-km-z]+$/.test(x)) return false;
  try {
    return getBase58Encoder().encode(x).length === 32;
  } catch {
    return false;
  }
}

/** The first argument: only the program's own accounts are ever listed. */
export const checkProgram = ([p]: readonly unknown[]) => (p === PROGRAM_ID ? null : "the program's own id");

/** Why this config is not one of the site's two lists; null when it is. `encoding` and the keys are checked before. */
export function listProblem(config: Record<string, unknown>): string | null {
  // The kit's default and the only one the site sends (the fix round, diff audit I-2).
  if (config.commitment !== "confirmed") return "commitment confirmed only";
  const filters = config.filters;
  if (!Array.isArray(filters) || filters.length !== 3) return "filters: a kind's two and one key";
  const kind = kindOf(filters);
  if (kind === null) return "filters: a prize's or a voucher's size and tag first";
  const key = filters[2];
  if (!isObject(key) || !keysAre(key, ["memcmp"]) || !isObject(key.memcmp)) return "filters: one memcmp last";
  const m = key.memcmp;
  if (!keysAre(m, ["offset", "bytes", "encoding"]) || m.encoding !== "base58") return "filters: one base58 memcmp";
  if (m.offset !== LISTED[kind]) return "filters: the memcmp at the kind's key";
  if (!is32Bytes(m.bytes)) return "filters: a memcmp of 32 bytes";
  return null;
}

/** How long a list's answer is served again (the fix round, red team M2): the page decodes and checks every item, and
 * the program checks every voucher's spend, so a few seconds of staleness cannot move money. */
export const LIST_CACHE_MS = 3_000;
/** The most items a list's answer may hold (red team L1): a campaign has at most a few sponsors, a wallet a few vouchers. */
export const LIST_MAX_ITEMS = 500;

/** A list's cache key, from its checked params alone: the kind and the 32-byte key it is listed by. */
export function listKey(params: readonly unknown[]): string {
  const filters = (params[1] as { filters: [unknown, unknown, { memcmp: { bytes: string } }] }).filters;
  return `getProgramAccounts:${kindOf(filters)}:${filters[2].memcmp.bytes}`;
}

/** The kind whose size and tag lead a filter list, or null. */
export const kindOf = (filters: readonly unknown[]): ListedKind | null =>
  (Object.keys(LISTED) as ListedKind[]).find((k) => same(filters.slice(0, 2), EXPECTED[k])) ?? null;
