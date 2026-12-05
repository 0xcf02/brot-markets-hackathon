/**
 * Purpose: the one reader and the one listing of a wallet's newest signatures that the site-wide win notification and a closed pot page's
 *          Victory box share (Sprint 52's fix round, privacy L1): `getSignaturesForAddress` is asked once for the wallet, and
 *          `getTransaction` is remembered per reader (../my-entries/events-in.ts), so a connected wallet that opens a closed pot costs
 *          the RPC service no second look. The wallet is in request bodies only, never in a URL. A listing is kept `LISTED_MS`; a new wallet
 *          drops the old one's reader and stops its reads. Since Sprint 53 (red team L8) each surface holds the look (`holdLook`) and
 *          lets go of it when it unmounts or the wallet goes: the last one to let go aborts the reads under way and forgets the wallet,
 *          its reader and its remembered transactions, and a listing that failed is not kept (a closed pot page opened within
 *          `LISTED_MS` of a refused read tries again). Pure of React, so a test counts the requests.
 * Version: 0.2.0 (Sprint 53: holdLook, no failed listing kept; 0.1.0, the shared look)
 * Sprint:  52 (lane qw, fix round); 53
 */
import type { SolanaRpc } from "@brot/sdk/read";

import { patientRpc } from "@/features/my-entries/patient-rpc";
import { RPC_URL } from "@/lib/config";
import { signaturesOnce, type SignaturesOnce } from "./signatures";

/** How long one listing of a wallet's signatures is reused. */
export const LISTED_MS = 20_000;

type Held = {
  wallet: string;
  reader: SolanaRpc;
  stop: AbortController;
  listed: SignaturesOnce | null;
  at: number;
  users: number;
};
let held: Held | null = null;

/** The wallet's one reader (a new wallet replaces it and aborts the old one's reads). */
export function readerFor(
  wallet: string,
  make: (signal: AbortSignal) => SolanaRpc = (s) => patientRpc(RPC_URL, s),
): SolanaRpc {
  if (held?.wallet === wallet) return held.reader;
  held?.stop.abort();
  const stop = new AbortController();
  held = { wallet, reader: make(stop.signal), stop, listed: null, at: 0, users: 0 };
  return held.reader;
}

/** The wallet's listing of newest signatures: the same one for `LISTED_MS`, then a fresh one. */
export function listedFor(wallet: string, now = Date.now()): SignaturesOnce {
  const reader = readerFor(wallet);
  if (held && (held.listed === null || now - held.at >= LISTED_MS)) {
    const mine = held;
    const once = signaturesOnce(reader, wallet);
    const listed: SignaturesOnce = () =>
      once().catch((error: unknown) => {
        // A refused or aborted listing is not kept: the next look asks again.
        if (mine.listed === listed) mine.listed = null;
        throw error;
      });
    mine.listed = listed;
    mine.at = now;
  }
  return held!.listed!;
}

/**
 * A surface takes part in the wallet's look (its effect calls this) and gets the function that lets go of it. The last one
 * to let go aborts the reads under way and forgets the wallet, its reader and its listing. Letting go twice counts once.
 */
export function holdLook(wallet: string, make?: (signal: AbortSignal) => SolanaRpc): () => void {
  readerFor(wallet, make);
  const mine = held!;
  mine.users += 1;
  let done = false;
  return () => {
    if (done) return;
    done = true;
    mine.users -= 1;
    if (mine.users > 0) return;
    mine.stop.abort();
    if (held === mine) held = null;
  };
}

/** For a test: forget everything held. */
export function forgetLook(): void {
  held?.stop.abort();
  held = null;
}
