/**
 * Purpose: the vouchers the reclaim looks at (RPC audit 2026-11-18, F1): every voucher is listed
 *          (`getProgramAccounts`) at most every `VOUCHER_RELIST_MS` instead of every cycle, and the list is kept between
 *          listings. Safe because a voucher lives at least a day (`VOUCHER_VALIDITY_MIN`, 86,400 s,
 *          constants/sections.rs), and nothing about one changes but its existence: `voucher_load` writes its expiry,
 *          loader and currency once, and once expired it can no longer be spent, only reclaimed, by anyone. So a new
 *          voucher is learnt at most ten minutes after its load, long before it can be reclaimed; and between listings
 *          the vouchers due a reclaim this cycle (expired by the chain's clock, not waiting on the backoff) are read
 *          again by address (`readAgain`: the head batch from the next cycle on), so one spent or reclaimed since the
 *          listing is dropped, never offered. Without a book (a test), every cycle lists, as before.
 * Version: 0.1.0
 * Sprint:  RPC audit, 2026-11-18
 */
import type { Address } from "@solana/kit";
import { decodeVoucher, type SolanaRpc } from "@brot/sdk/read";

import { listVouchers, type VoucherAt } from "./accounts-v5";
import { readAgain, type ChainView } from "./chain";

/** The longest the book goes without listing every voucher. */
export const VOUCHER_RELIST_MS = 600_000;

export type VoucherBook = { listed: VoucherAt[]; listedAt: number };
export const newVoucherBook = (): VoucherBook => ({ listed: [], listedAt: Number.NEGATIVE_INFINITY });

/** The backoff's key of a voucher's reclaim (settle-plan.ts's `stepKey`, reclaim-usdc.ts's). */
export const reclaimKey = (voucher: Address) => `voucherReclaim:${voucher}`;

/**
 * The vouchers this cycle's reclaim looks at: every one in a cycle that lists, otherwise the listed ones due a reclaim,
 * as the chain holds them now. `wall` is this machine's clock (the listing's timer); `ready` the backoff's test.
 */
export async function vouchersDue(
  rpc: SolanaRpc,
  book: VoucherBook | undefined,
  view: Pick<ChainView, "chain" | "accounts" | "sentAtRead" | "want">,
  wall: number,
  ready: (key: string) => boolean,
): Promise<VoucherAt[]> {
  if (!book) return listVouchers(rpc);
  if (wall - book.listedAt >= VOUCHER_RELIST_MS) {
    book.listed = await listVouchers(rpc);
    book.listedAt = wall;
    return book.listed;
  }
  const now = view.chain.unixTimestamp;
  const due = book.listed.filter(({ address, voucher }) => now > voucher.expiresAt && ready(reclaimKey(address)));
  if (due.length === 0) return [];
  const { accounts } = await readAgain(
    rpc,
    view,
    due.map((v) => v.address),
  );
  const fresh: VoucherAt[] = [];
  for (const { address } of due) {
    const held = accounts.get(address);
    try {
      if (held) fresh.push({ address, voucher: decodeVoucher(held) });
    } catch {
      // not a voucher any more: dropped below
    }
  }
  const gone = new Set(due.filter((v) => !fresh.some((f) => f.address === v.address)).map((v) => v.address));
  book.listed = book.listed.filter((v) => !gone.has(v.address));
  return fresh;
}
