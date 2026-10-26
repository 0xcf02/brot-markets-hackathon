/**
 * Purpose: run the test kit's account injectors and the slot matrix's mutations against a surfnet, unchanged: a
 *          recording stand-in for the four synchronous LiteSVM calls they make (`setAccount`, `getAccount`,
 *          `airdrop`, `minimumBalanceForRentExemption`), replayed on the surfnet with `surfnet_setAccount` and
 *          airdrops.
 * Version: 0.1.3 (Sprint 27: `getAccount`, which `injectCampaign` reads since Sprint 23 for the open count; 0.1.2,
 *          Sprint 23: the v2 sizes, 160, 192 and 1,024)
 * Sprint:  05 (SDK and the devnet cycle), lane OPS: the DoD row "the negative tests, the slot tests and one paid
 *          opening run once on a real validator"; 15 (the SealedFee's size, lane INV15); 23; 27
 *
 * The rent the kit asks for is the surfnet's own, read beforehand for every size the kit writes. The campaign
 * `base` mirrors tests/brot/slot-matrix-fixtures.ts, times taken from the surfnet's clock.
 *
 * `getAccount` answers from what the stand-in wrote, and for the config from the surfnet's copy read at the last
 * flush. The kit writes the config only to count an injected campaign as open (`holdSlot`): that write is replayed
 * as its change of `open_campaigns` on the live config, so a field a transaction changed since the last flush is
 * never written back; a config write that changes anything else stops the run.
 */
import { generateKeyPairSigner, type Address } from "@solana/kit";

import type { InjectedCampaign } from "../../tests/brot/campaigns";
import { decode, encode } from "../../tests/brot/layouts";
import { settleSplit } from "../../tests/brot/money-model";
import * as P from "../../tests/brot/program";
import type { World } from "../../tests/brot/setup";
import { GLOBAL_CONFIG } from "../../tests/brot/structs";

import { account, airdrop, clock, rentFor, type Account, type Rpc } from "./rpc";
import { setAccount } from "./surfnet";

type Recorded =
  | { kind: "set"; address: string; lamports: bigint; data: Uint8Array; owner: string; executable: boolean }
  | { kind: "airdrop"; address: string; lamports: bigint }
  | { kind: "open"; delta: bigint };

type Written = { address: string; data: Uint8Array; lamports: bigint; programAddress: string; executable: boolean };

/** The account as LiteSVM's `getAccount` returns it, or a missing one. */
const shown = (at: string, a: Written | null) =>
  a ? { exists: true, ...a, space: BigInt(a.data.length) } : { exists: false, address: at };

const asWritten = (a: Account): Written => ({
  address: a.address,
  data: a.data,
  lamports: a.lamports,
  programAddress: a.owner,
  executable: a.executable,
});

/** The change of `open_campaigns` a config write makes against `seen`; any other change stops the run. */
function openDelta(seen: Account | null, data: Uint8Array): bigint {
  if (!seen) throw new Error("the kit wrote a config the surfnet does not hold");
  const before = decode(GLOBAL_CONFIG, seen.data);
  const after = decode(GLOBAL_CONFIG, data);
  const same = encode(GLOBAL_CONFIG, { ...after, open_campaigns: before.open_campaigns });
  if (same.length !== seen.data.length || same.some((byte, i) => byte !== seen.data[i]))
    throw new Error("the kit's config write changes more than open_campaigns: the stand-in cannot replay it");
  return BigInt(after.open_campaigns) - BigInt(before.open_campaigns);
}

/** `open_campaigns` moved by `delta` on the config as the surfnet holds it now. */
async function replayOpen(rpc: Rpc, at: string, delta: bigint) {
  const live = await account(rpc, at);
  if (!live) throw new Error("the config is gone from the surfnet");
  const config = decode(GLOBAL_CONFIG, live.data);
  const data = encode(GLOBAL_CONFIG, { ...config, open_campaigns: Number(BigInt(config.open_campaigns) + delta) });
  await setAccount(rpc, at, { lamports: live.lamports, data, owner: live.owner, executable: live.executable });
}

/**
 * The account sizes the kit writes: data-less, mint, question marker (80, Sprint 24), referral link and voucher (96),
 * sealed fee, token account, the v2 join (160), entry (192), config and campaign (both 1,024, Sprint 23), and the v1
 * sizes the layout tests still write.
 */
const SIZES = [0, 45, 80, 82, 96, 112, 116, 134, 160, 165, 192, 400, 512, 611, 1_024, 1_112, 3_762];

/** A world the kit's helpers accept; their writes wait in `flush` until it is awaited. */
export type ShimWorld = { w: World; flush: () => Promise<void> };

export async function shimWorld(rpc: Rpc): Promise<ShimWorld> {
  const rent = new Map<number, bigint>();
  for (const size of SIZES) rent.set(size, await rentFor(rpc, size));
  const queue: Recorded[] = [];
  const configAt = await P.configPda();
  const written = new Map<string, Written>();
  let config = await account(rpc, configAt);
  const svm = {
    setAccount(a: Written) {
      if (a.address === configAt) {
        queue.push({ kind: "open", delta: openDelta(config, a.data) });
        return;
      }
      written.set(a.address, { ...a, lamports: BigInt(a.lamports) });
      queue.push({
        kind: "set",
        address: a.address,
        lamports: BigInt(a.lamports),
        data: a.data,
        owner: a.programAddress,
        executable: a.executable,
      });
    },
    getAccount(at: string) {
      if (at === configAt) return shown(at, config && asWritten(config));
      return shown(at, written.get(at) ?? null);
    },
    airdrop(address: string, lamports: bigint) {
      queue.push({ kind: "airdrop", address, lamports: BigInt(lamports) });
    },
    minimumBalanceForRentExemption(size: bigint) {
      const value = rent.get(Number(size));
      if (value === undefined) throw new Error(`no rent read for ${size} bytes: add the size to SIZES`);
      return value;
    },
  };
  const flush = async () => {
    for (const write of queue.splice(0)) {
      if (write.kind === "airdrop") await airdrop(rpc, write.address, write.lamports);
      else if (write.kind === "open") await replayOpen(rpc, configAt, write.delta);
      else await setAccount(rpc, write.address, write);
    }
    config = await account(rpc, configAt);
  };
  return { w: { client: { svm } } as unknown as World, flush };
}

const SOL = P.SOL;
/** The Split snapshot the settlement baselines use: 2 SOL on YES, 1 SOL on NO, 10% fee, 1% share. */
const SPLIT = settleSplit({ winning: 2n * SOL, losing: SOL, prize: 0n, feeBps: 1_000n, creatorBps: 100n });
export const SNAPSHOT = {
  settle_mode: 1,
  winning_total: 2n * SOL,
  losing_total: SOL,
  distributable: SPLIT.distributable,
  fee_total: SPLIT.fee,
  creator_share: SPLIT.creatorFromPot + SPLIT.creatorFromFee,
  creator_share_from_fee: SPLIT.creatorFromFee,
  prize_lamports: 0n,
};

let nextId = 7_000_000n;

/** A campaign to inject (slot-matrix-fixtures.ts `base`): a price kind, a funded creator, times around now. */
export async function base(rpc: Rpc, over: Partial<InjectedCampaign> = {}): Promise<InjectedCampaign> {
  const t = (await clock(rpc)).unixTimestamp;
  const creator = await generateKeyPairSigner();
  await airdrop(rpc, creator.address, 10n * SOL);
  return {
    id: nextId++,
    kind: P.ReaderKind.PriceTouch,
    metric: (await generateKeyPairSigner()).address as Address,
    target: 1n,
    creator: creator.address,
    opensAt: t - P.DAY,
    entriesCloseAt: t + P.DAY,
    deadlineAt: t + 2n * P.DAY,
    poolYes: 2n * SOL,
    poolNo: SOL,
    extra: { publish_time: t },
    ...over,
  };
}
