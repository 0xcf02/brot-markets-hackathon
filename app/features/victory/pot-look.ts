/**
 * Purpose: one look at the connected wallet's pot wins, with its gate (Sprint 51's fix round, privacy L3 and red team L7): nothing
 *          is read, from the chain or from Brot, while no pot format is on (before the config is read, off the cluster where the
 *          formats exist, every bit off); a pot the page would not show the wallet is never announced. The look asks the chain for
 *          the wallet's own transactions (the wallet in RPC request bodies only) and Brot for the shared lists only (./pot-win-lists.ts):
 *          no request of it carries the wallet or a pot's address in a path or a query. Pure of React, so a test records every
 *          request and fails if the gate goes.
 * Version: 0.1.0
 * Sprint:  51 (lane qw, the fix round)
 */
import type { GlobalConfig, SolanaRpc } from "@brot/sdk/read";

import { potItemShown, potSurfaceOpen } from "@/features/pot/gate";
import type { PotListApi } from "@/features/pot/own-reads";
import { stopped } from "@/features/my-entries/patient-rpc";
import { findPotWins, paidPots, type PotLook } from "./pot-wins";
import { sharedPotLookup } from "./pot-win-lists";
import { signaturesOnce, type SignaturesOnce } from "./signatures";

export async function potWinLook(a: {
  rpc: SolanaRpc;
  wallet: string;
  config: GlobalConfig | null | undefined;
  api: PotListApi;
  /** The look's one listing of the wallet's signatures, shared with the campaigns' look. */
  listed?: SignaturesOnce;
  cluster?: Parameters<typeof potSurfaceOpen>[1];
}): Promise<PotLook> {
  if (!potSurfaceOpen(a.config, a.cluster)) return { wins: [], complete: true };
  const read = await paidPots(a.rpc, a.wallet, a.listed ?? signaturesOnce(a.rpc, a.wallet));
  const gone = () => stopped(a.rpc);
  return findPotWins(
    read,
    a.wallet,
    sharedPotLookup(a.api, gone),
    (p) => potItemShown(a.config, p.names, a.wallet, a.cluster),
    gone,
  );
}
