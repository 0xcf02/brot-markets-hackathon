/**
 * Purpose: what an account read may return through brot-rpc (TP §3.5, by owner, since there is no list of accounts,
 *          D-i): an account owned by the program, one of the readers' programs (SPL Record since the seventh kind: the
 *          check-in mirror's record; Raydium CPMM on both clusters since the eighth: the pool-average kind's pool and its
 *          price record) or the Sysvar program comes back
 *          whole, and so do the two that hold a token's symbol, which names a graduation campaign's curve (Metaplex
 *          Token Metadata, and Token-2022 for a mint that keeps its metadata in itself); any other comes back with its
 *          owner and size but no data, so the creation box can still say whose it is while the relay serves no other
 *          program's bytes; a missing one stays null. The program's ProgramData is the one exception by address (A-8),
 *          and only as a slice of offset 0 and at most 45 bytes. What may be cached: another program's account and the
 *          sysvars, never the program's own (a page acts on its config, its campaigns and its entries: the web smoke
 *          through the relay saw a reload inside the cache's life keep a pause that had ended), a missing account or
 *          ProgramData. Since 2026-11-17 the answer-cutting helpers live here (moved unchanged from relay.ts, to keep it
 *          under 200 lines). Pure.
 * Version: 0.1.5 (2026-11-17: the cutting helpers moved in; 0.1.4, 2026-11-12: Raydium CPMM, whose pools came back
 *          empty and every pool-average opening on v5 was refused as ReaderBadLayout; 0.1.3, 2026-11-09: SPL Record, the check-in mirror's record; 0.1.2, a token's symbol: Token Metadata and Token-2022; 0.1.1, the sixth reader's program, Meteora DBC)
 * Sprint:  08 (indexer, API, relay and points); the sixth kind's site; security hardening, 2026-11-17
 */
import {
  BPF_LOADER_UPGRADEABLE_ID,
  CPMM_DEVNET_PROGRAM_ID,
  CPMM_PROGRAM_ID,
  DAMM_V2_PROGRAM_ID,
  DBC_PROGRAM_ID,
  PROGRAM_DATA_METADATA_LEN,
  PROGRAM_ID,
  PYTH_RECEIVER_ID,
  SPL_TOKEN_PROGRAM_ID,
  SPL_RECORD_PROGRAM,
  STAKE_POOL_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_METADATA_PROGRAM_ID,
  VOTE_PROGRAM_ID,
} from "@brot/sdk/read";

/** The owner of every sysvar the clients read (the Clock; the EpochSchedule since Sprint 19). */
export const SYSVAR_OWNER = "Sysvar1111111111111111111111111111111111111";
const SERVED = new Set<string>([
  PROGRAM_ID,
  PYTH_RECEIVER_ID,
  SPL_TOKEN_PROGRAM_ID,
  DAMM_V2_PROGRAM_ID,
  DBC_PROGRAM_ID,
  STAKE_POOL_PROGRAM_ID,
  VOTE_PROGRAM_ID,
  SPL_RECORD_PROGRAM,
  CPMM_PROGRAM_ID,
  CPMM_DEVNET_PROGRAM_ID,
  SYSVAR_OWNER,
  TOKEN_METADATA_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
]);

export type AccountInfo = { owner?: unknown; data?: unknown; [field: string]: unknown } | null;

/** The account as the relay returns it: whole when its owner is served, else its owner and size with no data. */
export function served(info: AccountInfo): AccountInfo {
  if (info === null || typeof info !== "object") return null;
  if (typeof info.owner === "string" && SERVED.has(info.owner)) return info;
  return { ...info, data: ["", "base64"] };
}

/** ProgramData as A-8 reads it: at that one address, owned by the upgradeable loader, the first 45 bytes at most. */
export function servedProgramData(info: AccountInfo): AccountInfo {
  if (info === null || typeof info !== "object") return null;
  return info.owner === BPF_LOADER_UPGRADEABLE_ID ? info : { ...info, data: ["", "base64"] };
}

/** The slice A-8 asks for: offset 0, a length of at most 45. */
export const isProgramDataSlice = (slice: unknown) => {
  const s = slice as { offset?: number; length?: number } | undefined;
  return s?.offset === 0 && typeof s.length === "number" && s.length >= 1 && s.length <= PROGRAM_DATA_METADATA_LEN;
};

/** Whether an answer holding this account may be cached for a moment: never the program's own, never a missing one. */
export function cacheable(info: AccountInfo): boolean {
  if (info === null || typeof info !== "object") return false;
  return typeof info.owner === "string" && info.owner !== PROGRAM_ID;
}

/** An account answer cut by owner: `value` is one account (getAccountInfo) or a list (getMultipleAccounts). */
export function cut(result: unknown, programData: boolean): unknown {
  const r = result as { value?: unknown } | null;
  if (!r || typeof r !== "object" || !("value" in r)) return result;
  const one = (info: unknown) => (programData ? servedProgramData : served)(info as AccountInfo);
  return { ...r, value: Array.isArray(r.value) ? r.value.map(one) : one(r.value) };
}

/** A list's accounts cut by owner as well (the program's own come back whole); an answer that is no list lists none. */
export function cutList(result: unknown): unknown {
  if (!Array.isArray(result)) return [];
  return result.map((item: { account?: AccountInfo } | null) => ({ ...item, account: served(item?.account ?? null) }));
}

/** Whether an account answer (one account or a list) may be cached: every account in it cacheable. */
export const allCacheable = (result: unknown) => {
  const value = (result as { value?: unknown } | null)?.value;
  return Array.isArray(value) ? value.every((v) => cacheable(v as AccountInfo)) : cacheable(value as AccountInfo);
};

/**
 * Whether every account in the answer is a Pyth price account (owned by its receiver). Each open home page reads its
 * feed every 3 s, while devnet's feeds are rewritten every 75–90 s (deploy/vps/v5-pyth-pusher), so such an answer is
 * kept longer (`RELAY_PRICE_CACHE_MS`). Every visitor shares one upstream read per window.
 */
export const allPriceAccounts = (result: unknown) => {
  const value = (result as { value?: unknown } | null)?.value;
  const list = Array.isArray(value) ? value : [value];
  return list.length > 0 && list.every((v) => (v as AccountInfo)?.owner === PYTH_RECEIVER_ID);
};
