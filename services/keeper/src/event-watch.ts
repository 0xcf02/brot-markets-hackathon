/**
 * Purpose: the keeper's watch for events it cannot decode or that are ahead of its build (QUESTION-FORMATS-SPEC 1.0.2 sections
 *          9 and 18, item 10; Sprint 57's A4). The keeper reads events only through the SDK: its simulations (`simulate`, the
 *          landing, the contest's re-read, the sweep) and the second read's transactions (`searchResolvedEvent`); the SDK drops
 *          an event it does not decode in silence, so the keeper never stops on one. This RPC wrapper reads the same answers
 *          on the way back, `simulateTransaction` and `getTransaction`, names every event the SDK does not decode
 *          (unknown-events.ts) and hands each to `onUnknown` (the `unknown_event` alert), and every event it reads that its
 *          cluster's build lacks to `onAhead` (the `event_ahead_of_build` notice); the answer itself goes to the caller
 *          unchanged, so the keeper goes on exactly as before. Every other method passes through untouched.
 * Version: 0.2.0 (Sprint 57, A4: the events it names are those no build the SDK lists has; the read list; 0.1.0, Sprint 46)
 * Sprint:  46 (the question expansion's services, lane qs); 57 (lane qs)
 *
 * [PROP] The keeper's build follows `KEEPER_CLUSTER` through the SDK's one mapper: `mainnet` the mainnet build, `devnet`
 * and `local` the default (devnet) build, which a local cluster runs. A simulation's inner instructions come with
 * addresses (the node writes them so); one written with indexes cannot be placed without the message's keys and is
 * not named. A watch that throws never reaches the caller: the answer is returned first, the watch is best effort.
 */
import { clusterFromName, type Cluster, type RpcTransaction, type SolanaRpc } from "@brot/sdk/read";

import type { KeeperCluster } from "./config";
import { readEvents, type AheadEvent, type UnknownEvent } from "./unknown-events";

/** The program build a keeper of `cluster` reads, by the SDK's one mapper. */
export const keeperBuild = (cluster: KeeperCluster): Cluster => clusterFromName(cluster === "local" ? "" : cluster);

type Pending = { send(options?: unknown): Promise<unknown> };
type Answer = { context?: { slot?: unknown }; value?: { err?: unknown; innerInstructions?: unknown } } | null;

/** A simulation's answer in the shape the decoder reads: its inner instructions, no static keys. */
function simulated(answer: Answer): RpcTransaction | null {
  const value = answer?.value;
  if (!value) return null;
  return {
    slot: (answer?.context?.slot as bigint | number | undefined) ?? 0,
    transaction: { signatures: ["simulation"], message: { accountKeys: [] } },
    meta: { err: value.err ?? null, innerInstructions: (value.innerInstructions ?? []) as never },
  };
}

/** `rpc`, with its simulations and transactions read for unknown events on the way back. */
export function watchEvents(
  rpc: SolanaRpc,
  cluster: Cluster,
  onUnknown: (event: UnknownEvent) => void,
  onAhead: (event: AheadEvent) => void = () => {},
): SolanaRpc {
  const look = (tx: RpcTransaction | null) => {
    if (!tx) return;
    try {
      // An undecodable event (an enum value no variant names) is named too, `why` telling it apart; the SDK's own
      // decoding of the answer still refuses it to the caller, which never sees a guess.
      const read = readEvents(tx, cluster);
      for (const event of [...read.unknown, ...read.undecodable]) onUnknown(event);
      for (const event of read.ahead) onAhead(event); // Sprint 57: read and kept, but the build lacks it
    } catch {
      // The watch is best effort: its own error never reaches the caller.
    }
  };
  return new Proxy(rpc, {
    get(target, property, receiver) {
      const value = Reflect.get(target, property, receiver) as unknown;
      if (property !== "simulateTransaction" && property !== "getTransaction") return value;
      return (...args: unknown[]) => {
        const pending = (value as (...a: unknown[]) => Pending).apply(target, args);
        return {
          ...pending,
          async send(options?: unknown) {
            const answer = await pending.send(options);
            look(property === "simulateTransaction" ? simulated(answer as Answer) : (answer as RpcTransaction | null));
            return answer;
          },
        };
      };
    },
  });
}
