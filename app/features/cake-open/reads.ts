/**
 * Purpose: what kind 19's creation box reads and checks before "Review and sign" (QUESTION-FORMATS-SPEC 1.0.4 sections
 *          4.1, 6.2, 6.3 and 12): the program's config, shared from the main box's own read (../open-campaign/
 *          config-feed.ts, so the box adds no config read); when the box is open, the chain's clock with its epoch's
 *          start and the epoch schedule (a pool question's pace), and the pools a draft names; then `cake_create`'s
 *          rules on the draft's question and the opening's own (the formats section and the public bits), the SDK's
 *          mirrors in the program's order. Whether the box shows at all, and which shapes it offers, follow the
 *          config's `kinds_enabled`, `formats_enabled`, `public_kinds` and `public_sources` (red team M2). Reads only;
 *          `prepareCakeOpening` reads and checks all of it again.
 * Version: 0.2.0 (Sprint 48's fix round: the config shared, the Clock and EpochSchedule only while open, the public
 *          bits, the opening's checks before review; 0.1.0)
 * Sprint:  48 (lane qw)
 */
import {
  CLOCK_SYSVAR_ID,
  cakeOpening,
  checkCakeCreate,
  epochScheduleFromBytes,
  EPOCH_SCHEDULE_SYSVAR_ID,
  fetchRawMany,
  isRefusal,
  ReaderKind,
  requireFormatsForOpening,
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
export type CakeChain = Omit<CakeWorld, "config">;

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

/** The Clock and the EpochSchedule, in one call (the config comes from the main box's read). */
export async function readCakeChain(rpc: SolanaRpc): Promise<CakeChain> {
  const [clock, schedule] = await fetchRawMany(rpc, [CLOCK_SYSVAR_ID, EPOCH_SCHEDULE_SYSVAR_ID]);
  if (!clock) throw new Error("the Clock sysvar is missing");
  const { chain, epochStart } = clockOf(clock.data);
  const pace = schedule
    ? { epochStartTimestamp: epochStart, epochSchedule: epochScheduleFromBytes(schedule.data) }
    : null;
  return { chain, pace };
}

/** The pools a question names, in subject order (`null` where none exists). */
export async function readPools(rpc: SolanaRpc, q: CakeQuestion): Promise<(FetchedAccount | null)[]> {
  const pools = q.subjects.flatMap((s) => (s.pool ? [s.pool] : []));
  return pools.length === 0 ? [] : fetchRawMany(rpc, pools);
}

/** The wallet is the config's house opener (a house opening reads no public bit). */
export const isHouseOpener = (config: GlobalConfig, wallet: string | null | undefined): boolean =>
  wallet !== null && wallet !== undefined && config.roles.houseOpener === wallet;

const bit = (mask: number, i: number) => ((mask >>> i) & 1) === 1;

/**
 * Whether the box shows at all: the devnet build (the only one with kind 19), the config read, bit 19 of its
 * `kinds_enabled` on, and kind 19 public (`public_kinds` bit 19) or the wallet the house opener. Nothing of the box
 * is on the page, and it reads nothing, otherwise.
 */
export function cakeBoxOpen(config: GlobalConfig | null | undefined, wallet?: string | null): boolean {
  if (SITE_CLUSTER !== "devnet" || config === null || config === undefined) return false;
  if (!bit(config.switches.kindsEnabled, ReaderKind.CakeAnswer)) return false;
  const formats = storedFormats(config);
  return isHouseOpener(config, wallet) || (formats !== null && bit(formats.publicKinds, ReaderKind.CakeAnswer));
}

/** The shapes the box offers now: their format switched on and, but for the house opener, their source public. */
export function shapesOpen(
  config: GlobalConfig | null,
  shapes: readonly CakeShape[],
  wallet?: string | null,
): CakeShape[] {
  const formats = config ? storedFormats(config) : null;
  if (!config || !formats) return [];
  const house = isHouseOpener(config, wallet);
  return shapes.filter(
    (shape) =>
      bit(formats.formatsEnabled, specOf(shape).format) && (house || bit(formats.publicSources, specOf(shape).source)),
  );
}

/** `cake_create`'s refusal of `q` now, then the opening's (the formats section, the public bits), or `null`. */
export function cakeRefusal(
  q: CakeQuestion,
  world: CakeWorld,
  pools: readonly (FetchedAccount | null)[],
  opener?: string | null,
): BrotErrorName | null {
  const config = world.config;
  if (!config) return "FormatsSectionUnset";
  try {
    checkCakeCreate({
      question: q,
      config,
      chain: world.chain,
      cluster: "devnet",
      pools,
      ...(world.pace ? { pace: world.pace } : {}),
    });
    const house = isHouseOpener(config, opener);
    requireFormatsForOpening(ReaderKind.CakeAnswer, config, house);
    // `cake_opening.rs` `read`: the Cake this opening creates is fresh, its own, in the question's currency.
    const subjects = q.subjects.map((s) => ({ source: s.source }));
    const cake = {
      content: { currency: q.currency ?? 0 },
      flags: 0,
      subjects,
      subjectCount: subjects.length,
      payer: opener ?? "",
    };
    cakeOpening(cake as never, { currency: q.currency ?? 0, house, opener: opener ?? "", config });
    return null;
  } catch (error) {
    if (isRefusal(error)) return error.errorName;
    throw error;
  }
}
