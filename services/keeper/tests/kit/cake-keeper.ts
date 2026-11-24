/**
 * Purpose: the keeper's Cake duties on a LiteSVM world (Sprint 47, lane qs, the fix round), shared by its LiteSVM tests:
 *          a funded keeper behind the in-process RPC, its landing, its duties' dependencies with the posting stand-in
 *          (kit/cake-standin.ts) and a machine clock that moves an hour a run (every back-off is over), the alerts
 *          caught by kind and key, and one run as the runner makes it (`cakeDuties` on a fresh `readChainView`).
 * Version: 0.1.0
 * Sprint:  47 (lane qs)
 */
import type { World } from "../../../../tests/brot/setup";
import { fundedWallet } from "../../../../tests/brot/setup";
import { cakeDuties, type CakeDutyDeps } from "../../src/cake-duty";
import { createCakeMemory } from "../../src/cake-memory";
import { readChainView } from "../../src/chain";
import type { LandingContext } from "../../src/landing";
import { standInPoster } from "./cake-standin";
import { chainRpc } from "./litesvm-rpc";

export type KeeperOptions = Parameters<typeof standInPoster>[1] & {
  key?: boolean;
  backstopOnly?: boolean;
  fail?: boolean;
  stepMs?: number;
};

export async function cakeKeeperOn(w: World, o: KeeperOptions = {}) {
  const payer = await fundedWallet(w, 10n);
  const chain = chainRpc(w);
  const landing: LandingContext = {
    ...{ rpc: chain.rpc, payer, fees: { floor: 0n, ceiling: 1_000_000n, maxLamports: 1_000_000n }, batchMax: 10 },
    ...{ timing: { rebroadcastMs: 0, maxWaitMs: 5_000 }, dryRun: false },
  };
  const alerts: string[] = [];
  const stand = standInPoster(w, o);
  let ms = 1_000_000;
  const deps: CakeDutyDeps = {
    memory: createCakeMemory(),
    alerter: { alert: (kind, key) => alerts.push(`${kind}:${key}`) > 0 },
    price: o.key === false ? null : ({} as NonNullable<CakeDutyDeps["price"]>),
    log: () => {},
    postProofs: o.fail ? async () => ({ unproven: [], failed: "the service is down", wouldSend: false }) : stand.post,
    backstopOnly: o.backstopOnly ?? false,
    nowMs: () => ms,
  };
  /** One run (the machine clock moved past every back-off first), and the view it ran on. */
  const cycle = async () => {
    ms += o.stepMs ?? 3_600_000;
    const view = await readChainView(chain.rpc, payer.address);
    return { report: await cakeDuties(deps, landing, view), view };
  };
  return { cycle, asked: stand.asked, alerts, deps, landing, chain, payer };
}
