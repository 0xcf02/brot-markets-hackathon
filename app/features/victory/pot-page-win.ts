/**
 * Purpose: the connected wallet's own win on a pot's page (Sprint 52, carried from 51), with its gate: nothing is read, from the chain or
 *          from Brot, before the config is read, off the cluster where the formats exist, while the pot's format is off or its sources
 *          are not public to a public wallet (../pot/gate.ts `potItemShown`), or with no wallet. The look asks the chain for the wallet's
 *          own newest transactions (the wallet in RPC request bodies only, never in a path or a query) and reads no Brot route at all:
 *          the pot is the page's own data. It is a win only by `potWinOf`'s rules (a hedge never scores; a split only; more back than in;
 *          no house demonstration and none that cannot be told) for the settlements that fell inside THIS opening's life. Pure of React,
 *          so a test records every request and fails if the gate goes.
 * Version: 0.1.0
 * Sprint:  52 (lane qw)
 */
import type { GlobalConfig, SolanaRpc } from "@brot/sdk/read";
import type { PotSummary } from "@brot/sdk/schemas";

import { potItemShown, potSurfaceOpen } from "@/features/pot/gate";
import { paidPots, potWinOf } from "./pot-wins";
import { potWinScreen, settledInOpening, type PotWinScreen } from "./pot-win-view";
import { signaturesOnce, type SignaturesOnce } from "./signatures";

export async function potPageWin(a: {
  rpc: SolanaRpc;
  wallet: string | null;
  config: GlobalConfig | null | undefined;
  pot: PotSummary;
  listed?: SignaturesOnce;
  cluster?: Parameters<typeof potSurfaceOpen>[1];
}): Promise<PotWinScreen | null> {
  const { wallet, config, pot } = a;
  if (!wallet || !potSurfaceOpen(config, a.cluster) || !potItemShown(config, pot.names, wallet, a.cluster)) return null;
  const read = await paidPots(a.rpc, wallet, a.listed ?? signaturesOnce(a.rpc, wallet));
  const mine = read.paid.filter((e) => e.pot === pot.pot && settledInOpening(e, pot));
  const win = potWinOf(mine, pot);
  return win ? potWinScreen(win, pot, mine) : null;
}
