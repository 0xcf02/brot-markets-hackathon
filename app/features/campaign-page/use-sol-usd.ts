/**
 * Purpose: SOL/USD as the program charges an added prize now (the band's low end, `readSolUsdPrice` with the config's
 *          price rules), read once per page reading, for the creator's own prize floor in whole US$ (sponsor.ts,
 *          `creatorMinUsd`); `null` while unread, or when the price is stale, too wide or unreadable: the panel then
 *          offers US$1 with the lamport floor, and the SDK's `prepareSponsorPrize` checks it all again before signing.
 * Version: 0.1.0
 * Sprint:  34 (the review's fix round)
 */
"use client";

import { useEffect, useState } from "react";
import {
  fetchRaw,
  readSolUsdPrice,
  SOL_USD_ACCOUNT,
  type ChainTime,
  type FetchedAccount,
  type GlobalConfig,
} from "@brot/sdk/read";

import { rpc } from "@/lib/rpc";

export type SolUsd = { price: bigint; exponent: number };

/** The price from the account as read, or `null` when the program would refuse it now. */
export function solUsdOf(account: FetchedAccount | null, chain: ChainTime, config: GlobalConfig): SolUsd | null {
  if (!account) return null;
  try {
    const rules = { maxPriceAge: config.params.maxPriceAge, maxPriceConfBps: config.params.maxPriceConfBps };
    const p = readSolUsdPrice(account, chain, rules);
    return { price: p.price, exponent: p.exponent };
  } catch {
    return null;
  }
}

export function useSolUsd(chain: ChainTime, config: GlobalConfig, wanted: boolean): SolUsd | null {
  const [price, setPrice] = useState<SolUsd | null>(null);
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    fetchRaw(rpc, SOL_USD_ACCOUNT).then(
      (raw) => live && setPrice(solUsdOf(raw ? { ...raw, address: SOL_USD_ACCOUNT } : null, chain, config)),
      () => live && setPrice(null),
    );
    return () => {
      live = false;
    };
  }, [chain, config, wanted]);
  return price;
}
