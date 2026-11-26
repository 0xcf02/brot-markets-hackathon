/**
 * Purpose: a race's Cake as the keeper's rules read it, built field by field (Sprint 51, lane qs), and a fake Pyth service
 *          that answers each whole minute with the first update at or after it: the grid moments `OPEN` and `DEADLINE`,
 *          `race({ ... })` (absolute or percent targets, a recorded baseline, touches the Cake already holds, the book),
 *          `hermesOf(priceAt)` counting its requests, and `taskOf` building the Cake duty's task around a fake landing.
 * Version: 0.1.0
 * Sprint:  51 (lane qs)
 */
import { potCakeAddress, CakeState, Direction, Format, SubjectSource, type Cake } from "@brot/sdk/read";

import type { CakeTask } from "../../src/cake-duty";
import { createCakeMemory } from "../../src/cake-memory";
import { bit } from "../../src/cake-rules";
import type { HermesClient } from "../../src/pyth-hermes";
import { KEY } from "./accounts";
import { fakeLanding } from "./fake-landing";

/** On the minute grid: the opening and the deadline of a 100-minute race; its book closes an hour after the deadline. */
export const OPEN = 1_200_000n;
export const DEADLINE = OPEN + 6_000n;
export const HOLD = 43_200;
export const feedId = (n: number) => new Uint8Array(32).fill(n);
export const hex = (n: number) => Buffer.from(feedId(n)).toString("hex");

export type RaceOver = Partial<{
  fields: number[]; // per subject: 0 an absolute price, 1 a percent in bps
  directions: number[];
  targets: bigint[];
  /** The baselines recorded (subject indexes), each at `baseline`. */
  baselines: number[];
  baseline: bigint;
  /** Touches the Cake holds: subject -> minute (price `touchPrice`). */
  touches: Record<number, bigint>;
  touchPrice: bigint;
  infoAt: bigint;
  bookClosesAt: bigint;
  state: CakeState;
  /** The reserve's stale-baseline mask (bit `2 * subject` a baseline recorded stale). */
  stale: number;
  /** A race on DBC curves (question 87): the subjects are curves `KEY(24 + i)`, stamped rather than priced. */
  curves: boolean;
}>;

export function race(o: RaceOver = {}): Cake {
  const targets = o.targets ?? [8_000n, 70_000n];
  const n = targets.length;
  const records = Array.from({ length: 10 }, () => ({
    ...{ baseline: 0n, measure: 0n, eventAt: 0n, baselineSlot: 0n, measureSlot: 0n, exponent: -8 },
  }));
  let recorded = 0;
  for (const i of o.baselines ?? []) {
    recorded |= bit(i, 0);
    records[i]!.baseline = o.baseline ?? 100n;
  }
  for (const [i, minute] of Object.entries(o.touches ?? {})) {
    recorded |= bit(Number(i), 1);
    Object.assign(records[Number(i)]!, {
      measure: o.touchPrice ?? targets[Number(i)]!,
      eventAt: minute,
      measureSlot: 77n,
    });
  }
  const first = Object.values(o.touches ?? {}).reduce<bigint>((a, b) => (a === 0n || b < a ? b : a), 0n);
  return {
    state: o.state ?? CakeState.Open,
    format: Format.Race,
    subjectCount: n,
    subjects: targets.map((_, i) => ({
      source: o.curves ? SubjectSource.DbcGraduation : SubjectSource.PythPrice,
      field: o.fields?.[i] ?? 0,
      group: 0,
      direction: o.directions?.[i] ?? Direction.Above,
      account: o.curves ? KEY(24 + i) : "11111111111111111111111111111111",
      feedId: feedId(i + 1),
    })),
    recorded,
    records,
    content: { opensAt: OPEN, deadlineAt: DEADLINE, epochStart: 0n, epochEnd: 0n, targets, bounds: [], threshold: 0n },
    infoAt: o.infoAt ?? first,
    eventAt: first,
    bookClosesAt: o.bookClosesAt ?? DEADLINE + 3_600n,
    bookHoldSecs: HOLD,
    priceGraceSecs: 86_400,
    counterGraceSecs: 300,
    flags: 0,
    reserved: (() => {
      const bytes = new Uint8Array(107);
      new DataView(bytes.buffer).setUint32(0, o.stale ?? 0, true);
      return bytes;
    })(),
    ownerTag: 3,
    owner: "Pot",
    createdAt: OPEN,
    createdSlot: 500n,
  } as unknown as Cake;
}

/** A fake Pyth service: for each feed the first update at or after the minute, at `priceAt(feed, minute)`, 1 s after it. */
export function hermesOf(
  priceAt: (feed: number, minute: bigint) => bigint | null,
  fail: (minute: bigint) => Error | null = () => null,
  delay = 1n,
) {
  const asked: bigint[] = [];
  const client: HermesClient = {
    async updateAt(feeds, at) {
      asked.push(at);
      const error = fail(at);
      if (error) throw error;
      const updates = feeds.flatMap((f) => {
        const price = priceAt(Number(`0x${f.slice(0, 2)}`), at);
        if (price === null) return [];
        const parsed = { feedId: feedId(Number(`0x${f.slice(0, 2)}`)), price, conf: 1n, exponent: -8 };
        return [
          {
            message: new Uint8Array(),
            proof: [],
            parsed: { ...parsed, publishTime: at + delay, prevPublishTime: at - 1n },
          },
        ];
      });
      return { vaa: new Uint8Array(), updates };
    },
  };
  return { client, asked };
}

/**
 * A fake Pyth service that answers like the real one when feeds sit in different Pythnet slots: ONE BLOB PER FEED
 * (`updatesAt`), `updateAt` giving only the first (red team H1). `omit(feed, minute)` drops a feed from the answer
 * altogether, also when it is asked for alone.
 */
export function hermesBlobs(
  priceAt: (feed: number, minute: bigint) => bigint | null,
  omit: (feed: number, minute: bigint) => boolean = () => false,
) {
  const asked: { minute: bigint; feeds: number[] }[] = [];
  const blob = (feed: number, at: bigint) => {
    const price = priceAt(feed, at);
    if (price === null || omit(feed, at)) return null;
    const parsed = {
      feedId: feedId(feed),
      price,
      conf: 1n,
      exponent: -8,
      publishTime: at + 1n,
      prevPublishTime: at - 1n,
    };
    return { vaa: new Uint8Array([feed]), updates: [{ message: new Uint8Array(), proof: [], parsed }] };
  };
  const client: HermesClient = {
    async updatesAt(feeds, at) {
      const numbers = feeds.map((f) => Number(`0x${f.slice(0, 2)}`));
      asked.push({ minute: at, feeds: numbers });
      return numbers.flatMap((n) => blob(n, at) ?? []);
    },
    async updateAt(feeds, at) {
      const [first] = await client.updatesAt!(feeds, at);
      return first ?? { vaa: new Uint8Array(), updates: [] };
    },
  };
  return { client, asked };
}

/**
 * A fake Pyth service for the REAL feeds, by their hex id (the LiteSVM tests': BTC, SOL, ETH): the first update at or after
 * the minute, `priceAt(feed, minute)` null for none, published `delay` seconds after it, in exponent −8.
 */
export function hermesByHex(priceAt: (feed: string, minute: bigint) => bigint | null, delay = 2n) {
  const asked: bigint[] = [];
  const client: HermesClient = {
    async updateAt(feeds, at) {
      asked.push(at);
      const updates = feeds.flatMap((f) => {
        const price = priceAt(f, at);
        if (price === null) return [];
        const parsed = { feedId: Uint8Array.from(Buffer.from(f, "hex")), price, conf: 1n, exponent: -8 };
        return [
          {
            message: new Uint8Array(),
            proof: [],
            parsed: { ...parsed, publishTime: at + delay, prevPublishTime: at - 1n },
          },
        ];
      });
      return { vaa: new Uint8Array(), updates };
    },
  };
  return { client, asked };
}

/** The Cake duty's task for `cake` at chain time `now`, with a fake landing and the fake service. */
export async function taskOf(
  cake: Cake,
  now: bigint,
  hermes: HermesClient | null,
  extra: { recordable?: Set<string> | null; refuse?: Uint8Array[]; code?: bigint } = {},
) {
  const owner = KEY(21);
  const cakeAt = await potCakeAddress(owner);
  const fake = fakeLanding(extra.refuse ?? [], undefined, undefined, extra.code);
  const memory = createCakeMemory();
  const alerts: string[] = [];
  const details: Record<string, string | number>[] = [];
  const logs: Record<string, unknown>[] = [];
  const report = { cakes: 0, recorded: 0, resolved: 0, poolsUpdated: 0, failed: 0 };
  const posted: { at: bigint; feeds: string[] }[] = [];
  const deps = {
    memory,
    alerter: null,
    price: hermes ? { hermes } : null,
    log: (_: string, f: Record<string, unknown>) => void logs.push(f),
    recordable: extra.recordable ?? null,
    postProofs: async (_: unknown, store: typeof memory, at: bigint, feeds: string[]) => {
      posted.push({ at, feeds: [...feeds] });
      for (const f of feeds) store.proofs.set(`${f}:${at}`, KEY(10));
      return { unproven: [], failed: null, wouldSend: false };
    },
  };
  const task = {
    ...{ deps, landing: await fake.landing(), campaign: owner, cakeAt, cake, missing: [], nowMs: Date.now(), report },
    view: { chain: { unixTimestamp: now, slot: 10n, epoch: 0n } },
    reviewSecs: 43_200,
    alert: (kind: string, key: string, detail: Record<string, string | number> = {}) => {
      alerts.push(`${kind}:${key}`);
      details.push({ kind, key, ...detail });
    },
  } as unknown as CakeTask;
  return { task, fake, memory, alerts, details, logs, posted, owner, cakeAt, report };
}
