/**
 * Purpose: the voucher book (RPC audit 2026-11-18): every voucher listed at the first call and then every
 *          VOUCHER_RELIST_MS; between listings nothing is read until a listed voucher is due a reclaim (expired by the
 *          chain's clock, not waiting on the backoff), which is read again by address, dropped once it is gone, and
 *          handed to the next head batch; without a book, every call lists, as before. Vouchers live at least a day,
 *          so a ten-minute listing learns each one long before it can be reclaimed. A fake RPC that counts.
 * Version: 0.1.0
 * Sprint:  RPC audit, 2026-11-18
 */
import { describe, expect, test } from "bun:test";
import { getAddressEncoder, getBase64Decoder, type Address } from "@solana/kit";
import { ACCOUNT_LEN, ACCOUNT_TAG, LAYOUT_VERSION, PROGRAM_ID, type SolanaRpc } from "@brot/sdk/read";

import type { ChainView } from "../src/chain";
import { newVoucherBook, reclaimKey, vouchersDue, VOUCHER_RELIST_MS } from "../src/voucher-book";
import { KEY } from "./kit/accounts";

const NOW = 1_800_000_000n;

/** A SOL voucher's bytes (state/voucher.rs): `expires_at` at offset 43, `loaded_by` at 51. */
function voucherBytes(expiresAt: bigint): Uint8Array {
  const data = new Uint8Array(ACCOUNT_LEN.voucher);
  data.set([ACCOUNT_TAG.voucher, LAYOUT_VERSION.voucher]);
  new DataView(data.buffer).setBigInt64(43, expiresAt, true);
  data.set(getAddressEncoder().encode(KEY(9)), 51);
  return data;
}

function fakeChain(vouchers: Record<number, bigint>) {
  const accounts = new Map(Object.entries(vouchers).map(([n, at]) => [KEY(Number(n)) as string, voucherBytes(at)]));
  const calls: string[] = [];
  const raw = (data: Uint8Array) => ({
    owner: PROGRAM_ID,
    data: [getBase64Decoder().decode(data), "base64"],
    lamports: 1n,
  });
  const rpc = {
    getProgramAccounts: () => ({
      send: async () => (calls.push("list"), [...accounts].map(([pubkey, data]) => ({ pubkey, account: raw(data) }))),
    }),
    getMultipleAccounts: (list: string[]) => ({
      send: async () => {
        calls.push(`read ${list.length}`);
        return { value: list.map((at) => (accounts.has(at) ? raw(accounts.get(at)!) : null)) };
      },
    }),
  } as unknown as SolanaRpc;
  return { accounts, calls, rpc };
}

const view = (wanted: string[] = [], now = NOW) =>
  ({ chain: { slot: 1n, epoch: 1n, unixTimestamp: now }, want: (a: readonly string[]) => wanted.push(...a) }) as Pick<
    ChainView,
    "chain" | "want"
  >;
const at = (list: { address: Address }[]) => list.map((v) => v.address);
const always = () => true;

describe("the voucher book", () => {
  test("listed at the first call and every ten minutes; nothing read between while none is due", async () => {
    const chain = fakeChain({ 1: NOW + 86_400n, 2: NOW + 90_000n });
    const book = newVoucherBook();
    expect(at(await vouchersDue(chain.rpc, book, view(), 0, always))).toEqual([KEY(1), KEY(2)]);
    expect(await vouchersDue(chain.rpc, book, view(), VOUCHER_RELIST_MS - 1, always)).toEqual([]);
    expect(chain.calls).toEqual(["list"]);
    chain.accounts.set(KEY(3), voucherBytes(NOW + 86_400n)); // loaded since: learnt at the next listing
    expect(at(await vouchersDue(chain.rpc, book, view(), VOUCHER_RELIST_MS, always))).toContain(KEY(3));
    expect(chain.calls).toEqual(["list", "list"]);
    expect(VOUCHER_RELIST_MS).toBe(600_000);
  });

  test("a due voucher is read again by address and joins the next head batch; one gone since is dropped", async () => {
    const chain = fakeChain({ 1: NOW - 1n, 2: NOW + 86_400n, 3: NOW - 5n });
    const book = newVoucherBook();
    await vouchersDue(chain.rpc, book, view(), 0, always);
    chain.accounts.delete(KEY(3)); // reclaimed by someone else since the listing
    const wanted: string[] = [];
    expect(at(await vouchersDue(chain.rpc, book, view(wanted), 1_000, always))).toEqual([KEY(1)]);
    expect(wanted).toEqual([KEY(1), KEY(3)]);
    expect(at(book.listed)).toEqual([KEY(1), KEY(2)]);
    // Waiting on its backoff: not read at all.
    const waiting = (key: string) => key !== reclaimKey(KEY(1));
    expect(await vouchersDue(chain.rpc, book, view(), 2_000, waiting)).toEqual([]);
    expect(chain.calls).toEqual(["list", "read 2"]);
    // Not yet expired by the chain's clock (strictly after `expires_at`): not due.
    expect(await vouchersDue(chain.rpc, book, view([], NOW - 1n), 3_000, always)).toEqual([]);
    expect(chain.calls).toHaveLength(2);
  });

  test("without a book every call lists, as before", async () => {
    const chain = fakeChain({ 1: NOW - 1n });
    for (let i = 0; i < 3; i++) await vouchersDue(chain.rpc, undefined, view(), i, always);
    expect(chain.calls).toEqual(["list", "list", "list"]);
  });
});
