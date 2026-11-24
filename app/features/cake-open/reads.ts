/**
 * Purpose: what kind 19's creation box reads and checks before "Review and sign" (QUESTION-FORMATS-SPEC 1.0.4 sections
 *          4.1, 6.2, 6.3 and 12): the program's config (its `kinds_enabled`, formats section and tiers), the chain's
 *          clock with its epoch's start, the epoch schedule (a pool question's pace), and the pools a draft names; then
 *          `cake_create`'s rules on the draft's question, the SDK's mirror in the program's order (`checkCakeCreate`).
 *          Reads only; `prepareCakeOpening` reads and checks all of it again, the opening's own rules included.
 * Version: 0.1.0
 * Sprint:  48 (lane qw)
 */
import {
  CLOCK_SYSVAR_ID,
  checkCakeCreate,
  configAddress,
  decodeGlobalConfig,
  epochScheduleFromBytes,
  EPOCH_SCHEDULE_SYSVAR_ID,
  fetchRawMany,
  isRefusal,
  ReaderKind,
  storedFormats,
  type BrotErrorName,
  type CakeQuestion,
  type ChainTime,
  type EpochPace,
  type FetchedAccount,
  type GlobalConfig,
  type SolanaRpc,
} from "@brot/sdk/read";

import { SITE_CLUSTER } from "@/lib/config";

import { specOf, type CakeShape } from "./question";

export type CakeWorld = { config: GlobalConfig | null; chain: ChainTime; pace: EpochPace | null };

/** The Clock sysvar's slot, epoch start, epoch and Unix time (bytes 0, 8, 16 and 32, little-endian). */
function clockOf(data: Uint8Array): { chain: ChainTime; epochStart: bigint } {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const chain = {
    slot: view.getBigUint64(0, true),
    epoch: view.getBigUint64(16, true),
    unixTimestamp: view.getBigInt64(32, true),
  };
  return { chain, epochStart: view.getBigInt64(8, true) };
}

/** The config, the Clock and the EpochSchedule, in one call. */
export async function readCakeWorld(rpc: SolanaRpc): Promise<CakeWorld> {
  const [config, clock, schedule] = await fetchRawMany(rpc, [
    await configAddress(),
    CLOCK_SYSVAR_ID,
    EPOCH_SCHEDULE_SYSVAR_ID,
  ]);
  if (!clock) throw new Error("the Clock sysvar is missing");
  const { chain, epochStart } = clockOf(clock.data);
  const pace = schedule
    ? { epochStartTimestamp: epochStart, epochSchedule: epochScheduleFromBytes(schedule.data) }
    : null;
  return { config: config ? decodeGlobalConfig(config) : null, chain, pace };
}

/** The pools a question names, in subject order (`null` where none exists). */
export async function readPools(rpc: SolanaRpc, q: CakeQuestion): Promise<(FetchedAccount | null)[]> {
  const pools = q.subjects.flatMap((s) => (s.pool ? [s.pool] : []));
  return pools.length === 0 ? [] : fetchRawMany(rpc, pools);
}

/**
 * Whether the box shows at all: the devnet build (the only one with kind 19), the config read, and bit 19 of its
 * `kinds_enabled` on. While the bit is off nothing of the box is on the page.
 */
export const cakeBoxOpen = (config: GlobalConfig | null | undefined): boolean =>
  SITE_CLUSTER === "devnet" &&
  config !== null &&
  config !== undefined &&
  ((config.switches.kindsEnabled >>> ReaderKind.CakeAnswer) & 1) === 1;

/** The shapes the box offers now: those whose format the config's formats section has switched on. */
export function shapesOpen(config: GlobalConfig | null, shapes: readonly CakeShape[]): CakeShape[] {
  const formats = config ? storedFormats(config) : null;
  if (!formats) return [];
  return shapes.filter((shape) => ((formats.formatsEnabled >>> specOf(shape).format) & 1) === 1);
}

/** `cake_create`'s refusal of `q` now, or `null` when the program would create its Cake. */
export function cakeRefusal(
  q: CakeQuestion,
  world: CakeWorld,
  pools: readonly (FetchedAccount | null)[],
): BrotErrorName | null {
  if (!world.config) return "FormatsSectionUnset";
  try {
    checkCakeCreate({
      question: q,
      config: world.config,
      chain: world.chain,
      cluster: "devnet",
      pools,
      ...(world.pace ? { pace: world.pace } : {}),
    });
    return null;
  } catch (error) {
    if (isRefusal(error)) return error.errorName;
    throw error;
  }
}
