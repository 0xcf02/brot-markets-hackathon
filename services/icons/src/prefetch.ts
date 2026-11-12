/**
 * Purpose: the mints the icon service fetches ahead, on its own schedule (Sprint 43 §7.2, item 4, the first way in):
 *          the tokens named by live campaigns, read from the read API's campaign list on loopback (`ICONS_CAMPAIGNS_URL`,
 *          paged by 100). Today that is each graduation campaign's curve, whose base mint the SDK's
 *          `readCurveBaseMint` reads from the pool (owner first); the pool-price kind joins when its program code lands.
 *          A pool the reader refuses names no mint. Each mint is then warmed through icons.ts, inside its limits.
 * Version: 0.1.0
 * Sprint:  43 (the token beside its ticker)
 */
import { fetchRawMany, isRefusal, readCurveBaseMint, type SolanaRpc } from "@brot/sdk/read";

import type { Icons } from "./icons";

const PAGE = 100;
const MAX_PAGES = 50;
const BATCH = 100;

type ListPage = { total: number; campaigns: { kind: string; metric_account: string }[] };

/** The graduation pools of every campaign the read API lists. */
export async function campaignPools(apiUrl: string, get: typeof fetch = fetch): Promise<string[]> {
  const pools = new Set<string>();
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const answer = await get(new URL(`/api/v1/campaigns?limit=${PAGE}&offset=${page * PAGE}`, apiUrl), {
      signal: AbortSignal.timeout(10_000),
    });
    if (!answer.ok) throw new Error(`the campaign list answered ${answer.status}`);
    const body = (await answer.json()) as ListPage;
    for (const c of body.campaigns) if (c.kind === "DbcGraduated") pools.add(c.metric_account);
    if ((page + 1) * PAGE >= body.total) break;
  }
  return [...pools];
}

/** The base mint of each pool the graduation reader accepts. */
export async function poolMints(rpc: SolanaRpc, pools: readonly string[]): Promise<string[]> {
  const mints = new Set<string>();
  for (let i = 0; i < pools.length; i += BATCH) {
    for (const account of await fetchRawMany(rpc, pools.slice(i, i + BATCH))) {
      if (!account) continue;
      try {
        mints.add(readCurveBaseMint(account.owner, account.data));
      } catch (error) {
        if (!isRefusal(error)) throw error;
      }
    }
  }
  return [...mints];
}

/** One pass: list, read the mints, warm each in turn; how many fetches ran. */
export async function prefetchOnce(apiUrl: string, rpc: SolanaRpc, icons: Icons): Promise<number> {
  const mints = await poolMints(rpc, await campaignPools(apiUrl));
  let ran = 0;
  for (const mint of mints) if (await icons.warm(mint)) ran += 1;
  return ran;
}
