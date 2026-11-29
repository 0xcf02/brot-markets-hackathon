/**
 * Purpose: the keeper's pot tests' harness on LiteSVM (Sprint 50, lane qs), the Cake harness's twin (kit/cake-keeper.ts):
 *          a funded keeper behind the in-process RPC, its landing, the Cake duties' dependencies with the posting
 *          stand-in (kit/cake-standin.ts), the pots' duties sharing one memory and one USDC memory as main.ts wires them,
 *          the alerts caught by kind and key, a machine clock that moves an hour a run (every back-off is over unless
 *          `stepMs` says less), and one run as the runner makes it: the view, the pots found as the cycle finds them
 *          (`readPots`, the config's formats section), `cakeDuties`, then `potDuties`. The RPC's calls are counted.
 * Version: 0.1.0
 * Sprint:  50 (lane qs)
 */
import type { World } from "../../../../tests/brot/setup";
import { fundedWallet } from "../../../../tests/brot/setup";
import { cakeDuties, type CakeDutyDeps } from "../../src/cake-duty";
import { createCakeMemory } from "../../src/cake-memory";
import { readChainView } from "../../src/chain";
import type { LandingContext } from "../../src/landing";
import { createPotScan, readPots } from "../../src/pot-chain";
import { potDuties, type PotDutyDeps } from "../../src/pot-duty";
import { createUsdcState } from "../../src/usdc-state";
import { standInPoster } from "./cake-standin";
import { chainRpc } from "./litesvm-rpc";

export type PotKeeperOptions = Parameters<typeof standInPoster>[1] & {
  stepMs?: number;
  /** No Pyth service key: no price is recorded, and with `backstopOnly` a Cake is resolved only at its 30-day limit. */
  key?: boolean;
  backstopOnly?: boolean;
  /** The pots' duties off, as KEEPER_SETTLE=off leaves them: the Cakes are still recorded and resolved. */
  settle?: boolean;
};

export async function potKeeperOn(w: World, o: PotKeeperOptions = {}) {
  const payer = await fundedWallet(w, 10n);
  const chain = chainRpc(w);
  const landing: LandingContext = {
    ...{ rpc: chain.rpc, payer, fees: { floor: 0n, ceiling: 1_000_000n, maxLamports: 1_000_000n }, batchMax: 10 },
    ...{ timing: { rebroadcastMs: 0, maxWaitMs: 5_000 }, dryRun: false },
  };
  const alerts: string[] = [];
  /** Sprint 53's fix round: each alert's detail too, so a test can read the figures an alert carries. */
  const alertDetails: { kind: string; key: string; detail: Record<string, unknown> }[] = [];
  const alerter = {
    alert: (kind: string, key: string, detail: Record<string, unknown> = {}) => (alertDetails.push({ kind, key, detail }), alerts.push(`${kind}:${key}`) > 0),
  };
  const stand = standInPoster(w, o);
  const usdc = createUsdcState();
  const scan = createPotScan();
  const memory = createCakeMemory();
  let ms = 1_000_000;
  const logs: { event: string; fields: Record<string, unknown> }[] = [];
  const log = (event: string, fields: Record<string, unknown>) => void logs.push({ event, fields });
  const pot: PotDutyDeps = { memory, alerter: alerter as never, log, usdc, nowMs: () => ms };
  const deps: CakeDutyDeps = {
    ...{ memory, alerter: alerter as never, log, backstopOnly: o.backstopOnly ?? false },
    price: o.key === false ? null : ({} as NonNullable<CakeDutyDeps["price"]>),
    ...{ postProofs: stand.post, nowMs: () => ms, pot: o.settle === false ? null : pot },
  };
  /** One run (the machine clock moved first), on the view it read, with the pots as the cycle finds them. */
  const cycle = async () => {
    ms += o.stepMs ?? 3_600_000;
    const view = await readChainView(chain.rpc, payer.address);
    view.pots = await readPots(chain.rpc, scan, view.config, ms);
    const report = await cakeDuties(deps, landing, view);
    const pots = deps.pot ? await potDuties(deps.pot, landing, view) : null;
    return { report, pots, view };
  };
  return { cycle, asked: stand.asked, alerts, alertDetails, logs, deps, landing, chain, payer, usdc, scan };
}
