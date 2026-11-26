/**
 * Purpose: what /p/[pot] renders (Sprint 50): the pot's page once the config says a pot format is on and the pot reads, else
 *          one line. The route's address is checked as a base58 address before anything is asked of the chain; the connected
 *          wallet only names its own entries. Nothing here reads the chain while every pot format is off (./use-pot.ts).
 * Version: 0.1.0
 * Sprint:  50 (lane qw)
 */
"use client";

import { useWallet } from "@solana/wallet-adapter-react";

import { PotPage, PotWaiting } from "./pot-page";
import { usePot } from "./use-pot";

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function PotRoute({ address }: { address: string }) {
  const { publicKey } = useWallet();
  const valid = BASE58.test(address);
  const { state, reload } = usePot(valid ? address : "", publicKey?.toBase58() ?? null);
  if (!valid) return <PotWaiting status="missing" />;
  if (state.status === "ready") return <PotPage data={state.data} reload={reload} failed={state.failed} />;
  return <PotWaiting status={state.status} />;
}
