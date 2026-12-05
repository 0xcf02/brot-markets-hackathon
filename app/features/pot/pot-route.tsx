/**
 * Purpose: what /p/[pot] renders (Sprint 50): the pot's page once the config says a pot format is on and the pot reads, else
 *          one line; since Sprint 51 a pot whose account is gone is shown as a closed pot from the read API's route. The route's
 *          address is checked as a base58 address before anything is asked of the chain or the API; the connected wallet only
 *          names its own entries. Nothing here reads the chain while every pot format is off (./use-pot.ts).
 * Version: 0.2.0 (Sprint 51: the closed page; 0.1.0)
 * Sprint:  50 (lane qw); 51
 */
"use client";

import { useWallet } from "@solana/wallet-adapter-react";

import { ClosedPotPage } from "./closed-page";
import { PotPage, PotWaiting } from "./pot-page";
import { usePot } from "./use-pot";

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function PotRoute({ address, opening }: { address: string; opening?: number }) {
  const { publicKey } = useWallet();
  const valid = BASE58.test(address);
  const { state, reload } = usePot(valid ? address : "", publicKey?.toBase58() ?? null, opening);
  if (!valid) return <PotWaiting status="missing" />;
  if (state.status === "ready") return <PotPage data={state.data} reload={reload} failed={state.failed} />;
  if (state.status === "closed") return <ClosedPotPage data={state.data} />;
  return <PotWaiting status={state.status} />;
}
