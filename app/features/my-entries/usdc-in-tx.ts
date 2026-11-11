/**
 * Purpose: which campaigns a landed transaction moved USDC for, read from that transaction alone (F1c, red team RT-3):
 *          a campaign is in USDC when the top-level instruction of this program that emitted one of its events lists
 *          the campaign's token vault (`["vault_token", campaign]`) among its own accounts. The program refuses any
 *          token tail on a SOL campaign (`token_tail`, TokenTailNotExpected), so only a USDC campaign's instruction
 *          lands with it; an account listed by another instruction of the same transaction proves nothing. Once a
 *          campaign is closed its account is gone, and a baker's history holds no `CampaignOpened` (that event names
 *          the creator), which is how a closed USDC campaign's units were shown as lamports. An event this program
 *          emitted under another program's call is not classified here (the site and the keeper never call it so).
 *          The caller passes the wallet's own events only (events-in.ts, the review's M-1): every instruction that
 *          emits one of them refuses an extra account on a SOL campaign, while `finalize_campaign` and `resolve_campaign`
 *          ignore extra accounts, so their events beside the wallet's must never classify it.
 * Version: 0.1.1 (the review's M-1: the wallet's own events only; 0.1.0)
 * Sprint:  outside the roadmap (USDC on devnet, 2026-11-11)
 */
import { accountKeysOf, PROGRAM_ID, vaultTokenAddress, type DecodedEvent, type RpcTransaction } from "@brot/sdk/read";
import type { Address } from "@solana/kit";

/** A top-level instruction as `getTransaction` (encoding `json`) writes it: indexes into the account keys. */
type CompiledIx = { programIdIndex?: unknown; accounts?: unknown };

const instructionsOf = (tx: RpcTransaction): readonly CompiledIx[] => {
  const list = (tx.transaction.message as { instructions?: unknown }).instructions;
  return Array.isArray(list) ? (list as CompiledIx[]) : [];
};

/** The accounts of this program's top-level instruction at `index`, as addresses; `null` for any other program's. */
function ownAccounts(tx: RpcTransaction, keys: readonly string[], index: number): ReadonlySet<string> | null {
  const ix = instructionsOf(tx)[index];
  if (!ix || typeof ix.programIdIndex !== "number" || keys[ix.programIdIndex] !== PROGRAM_ID) return null;
  if (!Array.isArray(ix.accounts)) return null;
  return new Set(ix.accounts.map((i) => (typeof i === "number" ? keys[i] : undefined)).filter(Boolean) as string[]);
}

/** The campaigns among `events`' (all from `tx`) whose emitting instruction lists their token vault. */
export async function usdcCampaignsIn(tx: RpcTransaction, events: readonly DecodedEvent[]): Promise<string[]> {
  const keys = accountKeysOf(tx);
  const found = new Set<string>();
  for (const event of events) {
    const campaign = (event.data as { campaign?: unknown }).campaign;
    if (typeof campaign !== "string" || found.has(campaign)) continue;
    const accounts = ownAccounts(tx, keys, event.key.ixIndex);
    if (accounts?.has(await vaultTokenAddress(campaign as Address))) found.add(campaign);
  }
  return [...found];
}
