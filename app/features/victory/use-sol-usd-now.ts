/**
 * Purpose: SOL/USD for the Victory Screen's "≈ US$" line, read only when a SOL win's screen opens: the price account,
 *          the config's price rules and the chain's clock, in one go, so the screen needs nothing from the page around it
 *          (a closed campaign's page has no config or clock of its own). `null` while unread or when the program
 *          would refuse the price now (solUsdOf); display only, never a price a transaction uses.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (the Victory Screen, Brioche card #100)
 */
"use client";

import { useEffect, useState } from "react";
import { configAddress, decodeGlobalConfig, fetchRawMany, readChainTime, SOL_USD_ACCOUNT } from "@brot/sdk/read";

import { rpc } from "@/lib/rpc";
import { solUsdOf, type SolUsd } from "@/features/campaign-page/use-sol-usd";

async function readSolUsd(): Promise<SolUsd | null> {
  const [config, price] = await fetchRawMany(rpc, [await configAddress(), SOL_USD_ACCOUNT]);
  if (!config || config.data.length === 0) return null;
  return solUsdOf(price ?? null, await readChainTime(rpc), decodeGlobalConfig(config));
}

export function useSolUsdNow(wanted: boolean): SolUsd | null {
  const [price, setPrice] = useState<SolUsd | null>(null);
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    readSolUsd().then(
      (read) => live && setPrice(read),
      () => live && setPrice(null),
    );
    return () => {
      live = false;
    };
  }, [wanted]);
  return price;
}
