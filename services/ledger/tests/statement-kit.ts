/**
 * Purpose: what the statement tests share (Sprint 32), no cluster: a chain of the program's own events, encoded by the
 *          generated client and wrapped as a node writes a landed transaction (the indexer's test kit's way,
 *          services/indexer/tests/fake-chain.ts), each transaction at a chosen block time so a test can cross months
 *          and weeks, ingested by the real indexer into an in-memory file; a campaign's whole life with consistent
 *          numbers (its opening, its joins, the result, a finalize snapshot whose totals are its joins', the fee
 *          collected); a config change carrying the price limits; unique addresses; and the registries' records,
 *          signed by a generated team key at their own time. Never hand-written bytes. Each indexer file records a
 *          local cluster's genesis hash, as the indexer's start does (the second review).
 * Version: 0.1.1 (Sprint 48: a kind 19 opening with its Cake); Sprint: 32 (BD commissions, Levain goals, Crumbs); 48
 */
import { generateKeyPairSigner, getBase58Decoder, signBytes, type KeyPairSigner } from "@solana/kit";
import { EVENT_AUTHORITY, EVENT_IX_TAG, EVENTS, PROGRAM_ID, type RpcTransaction } from "@brot/sdk/read";

import * as T from "../../../packages/sdk/src/idl/generated/types";
import { openStore, stampGenesis } from "../../indexer/src/db/store";
import { createIngest } from "../../indexer/src/ingest";
import { noLive, opened, resolved, scripted, type FakeEvent } from "../../indexer/tests/fake-chain";
import { withV5 } from "../../indexer/tests/v5-fields";
import { nextLink, recordText, type SignedRecord } from "../src/records";
import type { Store } from "../src/store";

export const T0 = 1_800_000_000; // the fake chain's origin: 2027-01-15T08:00:00Z
/** The genesis hash the kit's indexer files record: a local cluster's, neither devnet's nor mainnet's. */
export const LOCAL_GENESIS = "7kTaUuJSoBS8CSSiHDZ3ETFig7ZNxVGoBEHGasbA3tRr";
export const SOL = 1_000_000_000n;
export const USD = 1_000_000n;
export const FEB = 1_801_440_000; // 2027-02-01T00:00:00Z
export const MAR = 1_803_859_200;
export const APR = 1_806_537_600;
export const MAY = 1_809_129_600;
export const DAY = 86_400;

const b58 = getBase58Decoder();
/** A unique, valid 32-byte address for `n`. */
export const addr = (n: number) =>
  b58.decode(new Uint8Array([...new Array(28).fill(0), 7, (n >> 16) & 255, (n >> 8) & 255, n & 255]));

const encoderOf = (name: string) =>
  (T as unknown as Record<string, () => { encode(value: never): Iterable<number> }>)[`get${name}Encoder`]();

/** A `ConfigChanged` with the price limits a valuation reads (and the team, if given). */
export function configWith(maxAge = 120, confBps = 50, team: readonly string[] = []): FakeEvent {
  const zero = T.getConfigChangedDecoder().decode(new Uint8Array(1_024));
  const keys = [...team, ...Array(5 - team.length).fill("11111111111111111111111111111111")];
  return {
    name: "ConfigChanged",
    data: {
      ...zero,
      teamLen: team.length,
      team: keys,
      params: { ...zero.params, entryPriceMaxAge: maxAge, maxPriceConfBps: confBps },
    },
  };
}

/** A join; `late` (only on a YES, at or after the proof: the earliest late join's time) is refunded whole. */
export type JoinSpec = {
  baker: string;
  side: 0 | 1;
  amount: bigint;
  t: number;
  usd?: bigint;
  flags?: number;
  late?: boolean;
};
export type CampaignSpec = {
  address: string;
  creator: string;
  openedAt: number;
  joins: JoinSpec[];
  /** 1 YES, 2 NO, 3 Void; the mode follows: Split when both sides have entries, OneSided otherwise, Refund on Void. */
  outcome?: 1 | 2 | 3;
  finalizedAt?: number;
  collectedAt?: number;
  origin?: number;
  id?: bigint;
  /** A fee that disagrees with the snapshot, for the hold. */
  feeOffset?: bigint;
  /** Sprint 37: the opening's currency (1, USDC); SOL unless set. */
  currency?: number;
  /** Sprint 48: more fields of the `CampaignOpened` (a kind 19's), and a `CakeCreated` landed with it, before it. */
  opening?: Record<string, unknown>;
  cake?: FakeEvent;
};

/** A chain of landed transactions at chosen block times, and the indexer's file built from it. */
export class Chain {
  readonly txs: RpcTransaction[] = [];
  private n = 0;

  /** A transaction at the slot of `blockTime`; `untimed`: the node gave it no block time (the second review's case). */
  add(blockTime: number, events: FakeEvent[], o: { untimed?: boolean } = {}): void {
    this.n += 1;
    const sig = b58.decode(
      new Uint8Array([...new Array(60).fill(9), (this.n >> 16) & 255, (this.n >> 8) & 255, this.n & 255, 1]),
    );
    const campaigns = [...new Set(events.map((e) => e.data.campaign as string | undefined))].filter(
      (x): x is string => x !== undefined,
    );
    const data = (e: FakeEvent) => {
      const { discriminator } = EVENTS.find((x) => x.name === e.name)!;
      const payload = encoderOf(e.name).encode(withV5(e.name, { entryYes: 0n, entryNo: 0n, ...e.data }) as never);
      return b58.decode(new Uint8Array([EVENT_IX_TAG, discriminator, ...payload]));
    };
    this.txs.push({
      slot: BigInt(blockTime - T0),
      blockTime: o.untimed === true ? null : BigInt(blockTime),
      transaction: {
        signatures: [sig],
        message: { accountKeys: [addr(1), PROGRAM_ID, EVENT_AUTHORITY, ...campaigns] },
      },
      meta: {
        err: null,
        innerInstructions: [
          { index: 0, instructions: events.map((e) => ({ programIdIndex: 1, accounts: [2], data: data(e) })) },
        ],
      },
    } as RpcTransaction);
  }

  /** A campaign's whole life with consistent numbers; returns its fee base (10% of the losing side, rounded up). */
  campaign(c: CampaignSpec): bigint {
    let seq = 0n;
    this.add(c.openedAt, [
      ...(c.cake ? [c.cake] : []),
      opened(c.address, {
        ...{ creator: c.creator, id: c.id ?? 7n, origin: c.origin ?? 0, tier: 1, currency: c.currency ?? 0 },
        ...c.opening,
      }),
    ]);
    const [pools, late] = [
      [0n, 0n],
      [0n, 0n],
    ];
    const lateOf = new Map<string, bigint[]>();
    let batch: { t: number; events: FakeEvent[] } | null = null; // joins at one time land in one transaction
    for (const j of c.joins) {
      seq += 1n;
      pools[j.side]! += j.amount;
      if (j.late) {
        late[j.side]! += j.amount;
        (lateOf.get(j.baker) ?? lateOf.set(j.baker, [0n, 0n]).get(j.baker)!)[j.side]! += j.amount;
      }
      const data = {
        ...{ campaign: c.address, seq, baker: j.baker, side: j.side, isFirst: seq === 1n, amount: j.amount },
        ...{ poolYes: pools[0], poolNo: pools[1], flags: j.flags ?? 0, turboAmount: 0n, usdMicros: j.usd ?? 0n },
        pricePublishTime: 0n,
      };
      if (batch !== null && batch.t !== j.t) this.add(batch.t, batch.events);
      if (batch === null || batch.t !== j.t) batch = { t: j.t, events: [] };
      batch.events.push({ name: "EntryAdded", data });
    }
    if (batch !== null) this.add(batch.t, batch.events);
    if (c.finalizedAt === undefined) return 0n;
    const outcome = c.outcome ?? 2;
    const early = [pools[0]! - late[0]!, pools[1]! - late[1]!];
    const [win, lose] = outcome === 1 ? [early[0]!, early[1]!] : [early[1]!, early[0]!];
    const mode = outcome === 3 ? 3 : win > 0n && lose > 0n ? 1 : 2;
    const fee = mode === 1 ? (lose * 1_000n + 9_999n) / 10_000n : 0n;
    const resolution = resolved(c.address, (seq += 1n), outcome);
    const proof = Math.min(c.finalizedAt, ...c.joins.filter((j) => j.late).map((j) => j.t));
    if (outcome === 1) resolution.data.publishTime = BigInt(proof);
    this.add(c.finalizedAt - 60, [resolution]);
    for (const [baker, [yes, no]] of lateOf) {
      const data = { campaign: c.address, seq: (seq += 1n), baker, joinsClosed: 1, lateYesAdded: yes, lateNoAdded: no };
      this.add(c.finalizedAt - 30, [{ name: "LateTallied", data }]);
    }
    const snapshot = {
      ...{ campaign: c.address, seq: (seq += 1n), settleMode: mode, refundedLate: late[0]! + late[1]! },
      ...{ winningTotal: mode === 3 ? 0n : win, losingTotal: mode === 3 ? 0n : lose, fromFee: 0n, distributable: 0n },
      ...{ feeTotal: fee, fromPot: 0n },
    };
    this.add(c.finalizedAt, [{ name: "CampaignFinalized", data: snapshot }]);
    if (c.collectedAt !== undefined) {
      const amount = fee + (c.feeOffset ?? 0n);
      const data = { campaign: c.address, seq: (seq += 1n), amount, openingFeeKept: 0n, houseShare: 0n, turboFee: 0n };
      this.add(c.collectedAt, [{ name: "FeeCollected", data }]);
    }
    return fee;
  }

  /** The indexer's file of this chain (in memory, or at `path`), the transactions sorted by slot; stamped `stamp`. */
  async indexer(path = ":memory:", stamp = LOCAL_GENESIS) {
    this.txs.sort((a, b) => Number(a.slot) - Number(b.slot));
    const store = openStore(path);
    stampGenesis(store, stamp); // before the ingest, as the indexer's start does
    await createIngest(scripted({ txs: this.txs }).rpc, store, { readLive: noLive, pageSize: 1_000 }).refresh();
    return store;
  }
}

/** A generated team key that signs registry records at their own time. */
export async function teamKey() {
  const signer: KeyPairSigner = await generateKeyPairSigner();
  const sign = async (store: Store, domain: string, kind: string, subject: string, body: unknown, at: number) => {
    const message = recordText({ domain, kind, subject, body, at }, nextLink(store));
    const signature = b58.decode(await signBytes(signer.keyPair.privateKey, new TextEncoder().encode(message)));
    return { message, signer: signer.address, signature } satisfies SignedRecord;
  };
  return { signer, sign, options: (now: number) => ({ authorized: (s: string) => s === signer.address, now }) };
}
