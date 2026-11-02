/**
 * Purpose: a list read from the chain in React (Sprint 36 fix lane s36f2): a campaign's added prizes or a wallet's
 *          vouchers (v5-reads.ts, each tried again a few times, list-retry.ts), read when its key is set, again when
 *          `round` moves (anything landed) and again on "Try again". The page sees only the read of the key it asks for
 *          (`listFor`): never another wallet's or another campaign's list, and once a read fails it sees the failure,
 *          not the list it held before. A read the page no longer wants (another key, the page left) is aborted.
 * Version: 0.1.0
 * Sprint:  36 (pre-beta verification), fix lane s36f2
 */
import { useEffect, useState } from "react";
import { address, type Address } from "@solana/kit";
import type { PrizeSponsor } from "@brot/sdk/read";

import { rpc } from "@/lib/rpc";
import { listSponsors, listVouchersOf, type VoucherAt } from "./v5-reads";

export type ListState<T> = { status: "loading" } | { status: "ready"; list: T[] } | { status: "failed" };
export type HeldList<T> = { key: string; state: ListState<T> };
export type ListRead<T> = { state: ListState<T> | null; retry: () => void };

/** What the page may show for `key`: `null` with no key, and nothing of a read held for another key. */
export function listFor<T>(held: HeldList<T> | null, key: string | null): ListState<T> | null {
  if (key === null) return null;
  return held !== null && held.key === key ? held.state : { status: "loading" };
}

/** The ready list, or `null` while loading or after a failure. */
export const readyList = <T>(state: ListState<T> | null): T[] | null => (state?.status === "ready" ? state.list : null);

function useList<T>(key: string | null, read: (key: string, signal: AbortSignal) => Promise<T[]>, round: number) {
  const [held, setHeld] = useState<HeldList<T> | null>(null);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (key === null) return;
    const stop = new AbortController();
    read(key, stop.signal).then(
      (list) => stop.signal.aborted || setHeld({ key, state: { status: "ready", list } }),
      () => stop.signal.aborted || setHeld({ key, state: { status: "failed" } }),
    );
    return () => stop.abort();
  }, [key, read, round, tries]);
  const retry = () => {
    setHeld(null);
    setTries((n) => n + 1);
  };
  return { state: listFor(held, key), retry };
}

const readSponsors = (key: string, signal: AbortSignal) => listSponsors(rpc, address(key), { signal });
const readVouchers = (key: string, signal: AbortSignal) => listVouchersOf(rpc, address(key), { signal });

/** A campaign's added prizes still open. */
export const useSponsorList = (campaign: Address | null, round: number): ListRead<PrizeSponsor> =>
  useList(campaign, readSponsors, round);

/** A wallet's unspent vouchers. */
export const useVoucherList = (wallet: string | null): ListRead<VoucherAt> => useList(wallet, readVouchers, 0);
