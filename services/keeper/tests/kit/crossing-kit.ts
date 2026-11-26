/**
 * Purpose: the harness of F9's crossing tests (Sprint 51, lane qs): a pot on the Clock (`when`), and the keeper's crossing
 *          duties on the simulated cluster of clock-sim.ts through the real landing path with a fake program that answers
 *          `ClockNotCrossed` (6335) until the cluster reaches the target, and, with `gate.deadline`, refuses `cake_resolve`
 *          before the deadline as the program does (`NotResolvableYet`). `outage` makes the Clock read throw for a while.
 * Version: 0.1.0
 * Sprint:  51 (lane qs)
 */
import { address } from "@solana/kit";
import { CakeState, Format, SubjectSource, potCakeAddress, type Cake } from "@brot/sdk/read";

import { potResolutionIxs } from "../../src/cake-ix";
import { createCrossings } from "../../src/crossing-duty";
import { cluster, T0 } from "./clock-sim";
import { fakeLanding } from "./fake-landing";

export const POT = address("8hVuTo69CRiKdbbMDTKhymnXXAVi6zqCikLz4EuDZbjo");

/** A pot's Cake on the Clock: slot `n` (field 0) or epoch `n` (field 1), deadline `d`. */
export const when = (o: { field: 0 | 1; n: bigint; d: bigint; done?: boolean }): Cake =>
  ({
    state: CakeState.Open,
    format: Format.When,
    subjectCount: 1,
    subjects: [
      { source: SubjectSource.Clock, field: o.field, group: 0, direction: 0, account: POT, feedId: new Uint8Array(32) },
    ],
    content: {
      opensAt: BigInt(T0 / 1_000),
      deadlineAt: o.d,
      threshold: o.field === 0 ? o.n : 0n,
      epochStart: o.field === 1 ? o.n : 0n,
      epochEnd: 0n,
    },
    infoAt: o.done ? 5n : 0n,
    counterGraceSecs: 300,
    recorded: o.done ? 2 : 0, // the crossing is the subject's measure record
  }) as unknown as Cake;

export async function harness(measured: number, extra: { active?: () => boolean } = {}) {
  const c = cluster();
  const fake = fakeLanding();
  const landing = await fake.landing();
  const rpc = landing.rpc as unknown as Record<string, (...a: unknown[]) => unknown>;
  const [simulate, send] = [rpc.simulateTransaction!, rpc.sendTransaction!];
  const refusal: { code: bigint | null } = { code: null };
  const gate: { deadline: bigint | null } = { deadline: null };
  /** The Clock read throws (an RPC 429) while the cluster's time in ms is in [from, to). */
  const outage = { from: 0, to: 0 };
  let target = { slot: 0n, epoch: null as bigint | null };
  const reached = () => (target.epoch === null ? c.chain().slot >= target.slot : c.chain().epoch >= target.epoch);
  const sentAt: { slot: bigint; epoch: bigint; unix: bigint; resolve: boolean }[] = [];
  const cakeAt = await potCakeAddress(POT);
  const resolveData = Buffer.from((await potResolutionIxs(cakeAt, POT))[0]!.data!);
  /** The wire holds `cake_resolve`'s bytes: the program refuses a record before N, never a resolution. */
  const isResolve = (wire: unknown) => Buffer.from(String(wire), "base64").includes(resolveData);
  rpc.simulateTransaction = (wire) => {
    // With a gate the fake is honest about `cake_resolve` (`NotResolvableYet`, 6072): not before the deadline, not once reached.
    const early = gate.deadline !== null && isResolve(wire) && (reached() || c.chain().unixTimestamp < gate.deadline);
    const code = refusal.code ?? (early ? 6072n : reached() || isResolve(wire) ? null : 6335n);
    return code === null
      ? simulate(wire)
      : {
          send: async () => ({
            context: { slot: 1n },
            value: {
              err: { InstructionError: [0n, { Custom: code }] },
              logs: [],
              unitsConsumed: 5_000n,
              innerInstructions: [],
            },
          }),
        };
  };
  rpc.sendTransaction = (wire) => {
    const now = c.chain();
    sentAt.push({ slot: now.slot, epoch: now.epoch, unix: now.unixTimestamp, resolve: isResolve(wire) });
    return send(wire);
  };
  let reads = 0;
  const [alerts, logs] = [[] as string[], [] as string[]];
  const crossings = createCrossings({
    ...{
      readClock: async () => {
        reads++;
        if (c.now() >= outage.from && c.now() < outage.to) throw new Error("429 Too Many Requests");
        return c.chain();
      },
      pace: async () => measured,
      now: c.now,
      setTimer: c.setTimer,
    },
    ...(extra.active ? { active: extra.active } : {}),
    ...{
      alerter: { alert: (kind: string, key: string) => (alerts.push(`${kind}:${key}`), true) },
      log: (e: string) => void logs.push(e),
    },
  });
  const view = (cake: Cake | null) =>
    ({ chain: c.chain(), pots: cake === null ? [] : [{ address: POT, pot: {}, cakeAt, cake }] }) as never;
  return {
    c,
    fake,
    landing,
    crossings,
    view,
    sentAt,
    reads: () => reads,
    alerts,
    refusal,
    gate,
    outage,
    aim: (t: typeof target) => (target = t),
    cakeAt,
  };
}
