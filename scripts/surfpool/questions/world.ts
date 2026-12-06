/**
 * Purpose: the one world of the question runs (Sprint 56, lane qp; QUESTION-FORMATS-SPEC section 15): an offline surfnet in
 *          the loopback-only namespace with brot-markets installed and its config initialized from the devnet file with every
 *          switch off (the switches rehearsal's world, ../switches-world.ts), then the switch plan of a question as Ronaldo
 *          would run it with the admin's setters, one at a time, each read back from the config: the features, the kinds, the
 *          formats section (its floors, the formats bits and what is public). Also the surfnet's clock (a time travel by slot or
 *          by time, waited out until the Clock sysvar is whole again), and every wallet a run needs.
 * Version: 0.1.0
 * Sprint:  56 (lane qp, Part A)
 *
 * Nothing reaches any cluster: no datasource, no fork read; a third-party account is written from tests/fixtures.
 */
import { buildSetFormats, buildSetLimits, buildSetSwitches, formatsSectionFrom } from "@brot/sdk/tx";
import { storedFormats } from "@brot/sdk/read";
import type { Address } from "@solana/kit";

import { account, clock, expectOk, send } from "../../validator/rpc";
import { setAccount } from "../../validator/surfnet";
import { readConfigOf, say, startSwitchWorld, type SwitchWorld } from "../switches-world";

export { check, say, SOL, USD, wallet } from "../switches-world";
export type QWorld = SwitchWorld & { slotMs: number; pinned?: boolean };

/** The slot time of a run: devnet's own (about 235 ms), so a slot target is reached inside a week of seconds. */
export const DEVNET_SLOT_MS = 235;

/** The binary under test: `--binary mainnet` sets QP_BINARY (run.ts), and the feed list, the config file and the program follow it. */
export const binary = (): "devnet" | "mainnet" => (process.env.QP_BINARY === "mainnet" ? "mainnet" : "devnet");

export async function openWorld(slotMs = DEVNET_SLOT_MS): Promise<QWorld> {
  return { ...(await startSwitchWorld(slotMs, binary())), slotMs };
}

/** What one step of a switch plan turns on: bit numbers (a feature's bit, a kind's number, a format's index, a source's). */
export type Plan = {
  features?: number;
  kinds?: number[];
  formats?: number[];
  publicKinds?: number[];
  sources?: number[];
};

/** The 14 subject floors of a devnet formats section: any value above zero lets a source through (QUESTION-FORMATS-SPEC 6.0). */
const FLOOR_USD = 50_000n;
const bits = (list: number[] = []) => list.reduce((m, b) => m | (1 << b), 0);

/**
 * The plan's steps, each a setter of the admin read back from the config: the features and the kinds
 * (`admin_set_switches`), then the formats section (`admin_set_formats`): the formats bits, `values_public` for the kinds
 * and the sources, every floor above zero. Each step ORs its bits into what the config holds.
 */
export async function switchOn(w: QWorld, label: string, plan: Plan) {
  const config = await readConfigOf(w.rpc);
  if (plan.features || plan.kinds?.length) {
    const switches = {
      featuresEnabled: config.switches.featuresEnabled | (plan.features ?? 0),
      kindsEnabled: config.switches.kindsEnabled | bits(plan.kinds),
    };
    expectOk(await send(w.rpc, w.admin, [await buildSetSwitches({ admin: w.admin, switches })]), `${label}: switches`);
    const back = (await readConfigOf(w.rpc)).switches;
    if (back.featuresEnabled !== switches.featuresEnabled || back.kindsEnabled !== switches.kindsEnabled)
      throw new Error(`${label}: the config does not hold the switches set`);
    say("switch", `${label}: features ${back.featuresEnabled}, kinds ${back.kindsEnabled}, read back`);
  }
  if (plan.formats || plan.publicKinds || plan.sources) {
    const now = await readConfigOf(w.rpc);
    const held = storedFormats(now);
    const section = formatsSectionFrom(now, {
      formatsEnabled: (held?.formatsEnabled ?? 0) | bits(plan.formats),
      publicKinds: (held?.publicKinds ?? 0) | bits(plan.publicKinds),
      publicSources: (held?.publicSources ?? 0) | bits(plan.sources),
      subjectFloorsUsd: Array.from({ length: 14 }, () => FLOOR_USD),
    });
    expectOk(await send(w.rpc, w.admin, [await buildSetFormats({ admin: w.admin, section })]), `${label}: formats`);
    const back = storedFormats(await readConfigOf(w.rpc));
    if (!back || back.formatsEnabled !== section.formatsEnabled || back.publicKinds !== section.publicKinds)
      throw new Error(`${label}: the config does not hold the formats section set`);
    if (back.publicSources !== section.publicSources) throw new Error(`${label}: values_public (sources) not held`);
    say(
      "switch",
      `${label}: formats ${back.formatsEnabled}, public kinds ${back.publicKinds}, public sources ${back.publicSources}, read back`,
    );
  }
}

/** `admin_set_limits` with the house kinds' bits added (the house paths, Part B), read back. */
export async function houseKindsOn(w: QWorld, kinds: number[]) {
  const config = await readConfigOf(w.rpc);
  const limits = { ...config.limits, houseKinds: config.limits.houseKinds | bits(kinds) };
  expectOk(
    await send(w.rpc, w.admin, [await buildSetLimits({ admin: w.admin, limits, fornada: config.fornada })]),
    "house kinds",
  );
  say("switch", `house kinds ${(await readConfigOf(w.rpc)).limits.houseKinds}, read back`);
}

/** The cluster's Unix time. */
export const nowOf = async (w: QWorld) => (await clock(w.rpc)).unixTimestamp;

type Travel = { slot?: bigint; timestamp?: bigint };

/**
 * Moves the surfnet's clock: to an absolute slot (its time follows at the world's slot time) or to a Unix time, then waits
 * until the Clock sysvar agrees with itself (right after a travel it reports a stale slot and epoch for a block or two).
 */
export async function travel(w: QWorld, to: Travel) {
  const body =
    to.slot !== undefined ? { absoluteSlot: Number(to.slot) } : { absoluteTimestamp: Number(to.timestamp!) * 1000 };
  await w.rpc.call("surfnet_timeTravel", [body]);
  for (let i = 0; i < 120; i++) {
    const c = await clock(w.rpc);
    const info = await w.rpc.call<{ absoluteSlot: number; epoch: number }>("getEpochInfo");
    if (c.slot === BigInt(info.absoluteSlot) && c.epoch === BigInt(info.epoch)) return c;
    await new Promise((done) => setTimeout(done, 100));
  }
  throw new Error("the Clock sysvar never agreed with the epoch info after a time travel");
}

/** The cluster waits `secs` seconds ahead of now (a time travel by time). */
export const advance = async (w: QWorld, secs: bigint) => travel(w, { timestamp: (await nowOf(w)) + secs });

export type Wallets = Address[];

const CLOCK_SYSVAR = "SysvarC1ock11111111111111111111111111111111";

/**
 * Surfpool 1.5.0 leaves `Clock.epoch_start_timestamp` at 0 (probed: it is 0 after every travel; a write to the sysvar is
 * overwritten at the next slot, and a paused clock lands no transaction). A run that reads an epoch's start (questions 51 and 51n,
 * 55, 76, 93, 137 and 137b; NOT 21, 50 or 52, which read the pool's epoch, the slot or a vote account) PINS the world: every `sendTransaction` first writes the epoch's start, `unix - slotIndex x slotMs`, into the Clock
 * sysvar, so the transaction runs under the clock the chain would have. The write and the send are a few milliseconds apart in
 *  a 235 to 450 ms slot; a run that lost the race fails its own checks, and the runner runs a pinned run ONCE more (run.ts, `[retry]`).
 */
export function pin(w: QWorld) {
  if (w.pinned) return;
  if (process.env.QP_MUTANT === "nopin") return console.log("[mutant] nopin: the epoch's start is not written");
  w.pinned = true;
  const call = w.rpc.call;
  w.rpc.call = async (method: string, params: unknown[] = []) => {
    if (method === "sendTransaction") await writeEpochStart(w, call);
    return call(method, params);
  };
}

async function writeEpochStart(w: QWorld, call: QWorld["rpc"]["call"]) {
  const info = await call<{ slotIndex: number }>("getEpochInfo");
  const now = await account(w.rpc, CLOCK_SYSVAR);
  const data = new Uint8Array(now!.data);
  const view = new DataView(data.buffer);
  const unix = view.getBigInt64(32, true);
  // QP_MUTANT=pinunix writes the current Unix time as the epoch's start, as a program reading the wrong field would see it.
  const start =
    process.env.QP_MUTANT === "pinunix" ? unix : unix - (BigInt(info.slotIndex) * BigInt(w.slotMs)) / 1_000n;
  view.setBigInt64(8, start, true);
  await setAccount(w.rpc, CLOCK_SYSVAR, { lamports: now!.lamports, data });
}
