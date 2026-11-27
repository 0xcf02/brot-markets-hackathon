/**
 * Purpose: the one reader and the one listing of a wallet's newest signatures that the site-wide win notification and a closed pot page's
 *          Victory box share (Sprint 52's fix round, privacy L1): `getSignaturesForAddress` is asked once for the wallet, and
 *          `getTransaction` is remembered per reader (../my-entries/events-in.ts), so a connected wallet that opens a closed pot costs
 *          the RPC service no second look. The wallet is in request bodies only, never in a URL. A listing is kept `LISTED_MS`; a new wallet
 *          drops the old one's reader and stops its reads. Pure of React, so a test counts the requests.
 * Version: 0.1.0
 * Sprint:  52 (lane qw, fix round)
 */
import type { SolanaRpc } from "@brot/sdk/read";

import { patientRpc } from "@/features/my-entries/patient-rpc";
import { RPC_URL } from "@/lib/config";
import { signaturesOnce, type SignaturesOnce } from "./signatures";

/** How long one listing of a wallet's signatures is reused. */
export const LISTED_MS = 20_000;

type Held = { wallet: string; reader: SolanaRpc; stop: AbortController; listed: SignaturesOnce | null; at: number };
let held: Held | null = null;

/** The wallet's one reader (a new wallet replaces it and aborts the old one's reads). */
export function readerFor(
  wallet: string,
  make: (signal: AbortSignal) => SolanaRpc = (s) => patientRpc(RPC_URL, s),
): SolanaRpc {
  if (held?.wallet === wallet) return held.reader;
  held?.stop.abort();
  const stop = new AbortController();
  held = { wallet, reader: make(stop.signal), stop, listed: null, at: 0 };
  return held.reader;
}

/** The wallet's listing of newest signatures: the same one for `LISTED_MS`, then a fresh one. */
export function listedFor(wallet: string, now = Date.now()): SignaturesOnce {
  const reader = readerFor(wallet);
  if (held && (held.listed === null || now - held.at >= LISTED_MS)) {
    held.listed = signaturesOnce(reader, wallet);
    held.at = now;
  }
  return held!.listed!;
}

/** For a test: forget everything held. */
export function forgetLook(): void {
  held?.stop.abort();
  held = null;
}
