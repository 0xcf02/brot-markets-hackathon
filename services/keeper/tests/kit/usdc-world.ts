/**
 * Purpose: the keeper's USDC world on LiteSVM (Sprint 37, lane s37a): Sprint 29's test world (`usdcWorld`: the USDC and
 *          CO_CREATOR switches on in that world's own config, a test mint set, never a build that ships), a funded
 *          keeper wallet, the in-process RPC, and the keeper's cycle context over them; every signature the keeper
 *          sends, kept so a test can read each landed transaction's events (how many `settle_entry` one carried).
 * Version: 0.1.0
 * Sprint:  37 (lane s37a). Needs target/deploy/brot_markets.so.
 */
import type { KeyPairSigner, Signature } from "@solana/kit";
import { decodeTransactionEvents, type DecodedEvent, type RpcTransaction } from "@brot/sdk/read";

import { fundedWallet } from "../../../../tests/brot/setup";
import { usdcWorld, type UsdcWorld } from "../../../../tests/brot/usdc-support";
import { chainRpc, type ChainRpc } from "./litesvm-rpc";
import { keeperContext, type KeeperWorld, type Log } from "./settle-world";

export type UsdcKeeperWorld = UsdcWorld & { keeper: KeyPairSigner; chain: ChainRpc; sent: string[] };

export async function usdcKeeperWorld(): Promise<UsdcKeeperWorld> {
  const w = await usdcWorld();
  const keeper = await fundedWallet(w, 10n);
  const chain = chainRpc(w);
  const sent: string[] = [];
  chain.beforeSend = async (signature) => void sent.push(signature);
  return { ...w, keeper, chain, sent };
}

/** The keeper's context in the USDC world: settlement on, retries at once (settle-world.ts's). */
export const usdcContext = (w: UsdcKeeperWorld, log?: Log) =>
  keeperContext({ keeper: w.keeper, chain: w.chain } as unknown as KeeperWorld, { log });

/** The events of each transaction sent since `from` that landed, in order. */
export async function landedEvents(w: UsdcKeeperWorld, from = 0): Promise<DecodedEvent[][]> {
  const out: DecodedEvent[][] = [];
  for (const signature of new Set(w.sent.slice(from))) {
    const tx = await w.chain.rpc
      .getTransaction(signature as Signature, { encoding: "json", maxSupportedTransactionVersion: 0 })
      .send();
    if (tx) out.push(decodeTransactionEvents(tx as unknown as RpcTransaction));
  }
  return out;
}
