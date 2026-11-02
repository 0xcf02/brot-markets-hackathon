/**
 * Purpose: the v5 accounts the site reads besides a campaign (Sprint 34), through the site's RPC and the SDK's decoders:
 *          a campaign's added prizes (its `PrizeSponsor` accounts still open), a wallet's vouchers (its `Voucher`
 *          accounts still unspent) and a wallet's Levain credits (its `OpeningCredits` record). Each list is a
 *          `getProgramAccounts` of one account kind (its size and tag) and the 32 bytes after the three-byte header
 *          (the campaign or the baker), and every account listed is decoded and checked again: the filters only spare
 *          the RPC from sending the others. Since Sprint 36 (fix lane s36f2) a refused or failed list is asked again
 *          a few times over a few seconds (list-retry.ts) before it fails, and a signal stops it.
 * Version: 0.2.0 (Sprint 36 lane s36f2: the lists tried again; 0.1.0, Sprint 34)
 * Sprint:  34 (the site for v5); 36
 */
import { getBase58Decoder, getBase58Encoder, type Address, type Base58EncodedBytes } from "@solana/kit";
import {
  AccountRefused,
  accountFilters,
  creditsAddress,
  decodeOpeningCredits,
  decodePrizeSponsor,
  decodeVoucher,
  fetchRaw,
  PROGRAM_ID,
  type OpeningCredits,
  type PrizeSponsor,
  type SolanaRpc,
  type Voucher,
} from "@brot/sdk/read";

import { withRetries, type RetryOptions } from "./list-retry";

/** Where the campaign (a `PrizeSponsor`) or the baker (a `Voucher`) sits: after the tag, the version and the bump. */
export const OWNER_OFFSET = 3n;

type Raw = { pubkey: Address; account: { owner: Address; data: [string, "base64"] } };

const bytesOf = (raw: Raw) => Uint8Array.from(atob(raw.account.data[0]), (c) => c.charCodeAt(0));

async function listBy(rpc: SolanaRpc, kind: "prizeSponsor" | "voucher", key: Address, retry: RetryOptions): Promise<Raw[]> {
  const bytes = getBase58Decoder().decode(getBase58Encoder().encode(key)) as Base58EncodedBytes;
  const filters = [...accountFilters(kind), { memcmp: { offset: OWNER_OFFSET, bytes, encoding: "base58" as const } }];
  const list = (abortSignal?: AbortSignal) =>
    rpc.getProgramAccounts(PROGRAM_ID, { encoding: "base64", filters }).send({ abortSignal });
  return (await withRetries(list, retry)) as unknown as Raw[];
}

function decodedOrNull<T>(raw: Raw, decode: (a: { owner: Address; data: Uint8Array }) => T): T | null {
  try {
    return decode({ owner: raw.account.owner, data: bytesOf(raw) });
  } catch (error) {
    if (error instanceof AccountRefused) return null;
    throw error;
  }
}

/** The campaign's added prizes still open, oldest first (the creator's own among them). */
export async function listSponsors(rpc: SolanaRpc, campaign: Address, retry: RetryOptions = {}): Promise<PrizeSponsor[]> {
  const found = (await listBy(rpc, "prizeSponsor", campaign, retry))
    .map((raw) => decodedOrNull(raw, decodePrizeSponsor))
    .filter((p): p is PrizeSponsor => p !== null && p.campaign === campaign);
  return found.sort((a, b) => (a.addedAt === b.addedAt ? a.sponsor.localeCompare(b.sponsor) : a.addedAt < b.addedAt ? -1 : 1));
}

export type VoucherAt = { address: Address; voucher: Voucher };

/** The wallet's unspent vouchers, the soonest to expire first. */
export async function listVouchersOf(rpc: SolanaRpc, baker: Address, retry: RetryOptions = {}): Promise<VoucherAt[]> {
  const found: VoucherAt[] = [];
  for (const raw of await listBy(rpc, "voucher", baker, retry)) {
    const voucher = decodedOrNull(raw, decodeVoucher);
    if (voucher && voucher.baker === baker) found.push({ address: raw.pubkey, voucher });
  }
  return found.sort((a, b) => (a.voucher.expiresAt < b.voucher.expiresAt ? -1 : 1));
}

/** The wallet's Levain credits record, or `null` when it has none (a wallet off the KOL list). */
export async function readCredits(rpc: SolanaRpc, creator: Address): Promise<OpeningCredits | null> {
  const raw = await fetchRaw(rpc, await creditsAddress(creator));
  if (!raw || raw.data.length === 0) return null;
  try {
    return decodeOpeningCredits(raw);
  } catch (error) {
    if (error instanceof AccountRefused) return null;
    throw error;
  }
}
