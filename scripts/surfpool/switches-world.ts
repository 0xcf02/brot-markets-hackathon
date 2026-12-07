/**
 * Purpose: the world of the switches rehearsal (scripts/surfpool/switches.ts; Sprint 37 lane s37c): an offline surfnet
 *          in the loopback-only namespace with brot-markets installed, its config initialized from the devnet file
 *          with **every switch off** (features 0, kinds 0, as the mainnet deploy ends: decision 7 of 2026-10-31), two
 *          team keys, the three roles each on its own key, a fee recipient of its own, vouchers valid for a day, and
 *          the real USDC mint (its captured mainnet bytes) set by the admin; then the flips, each planned by the same
 *          planner as scripts/deploy/switch-flip.ts and sent with the admin's key, and the refusals it checks.
 * Version: 0.1.2 (Sprint 58, lane qw: fixtures, init files and the mainnet binary resolve from the file, not the cwd; 0.1.1, Sprint 57, lane qw: a failed step stops the surfnet; the world's start can be injected, for the test)
 * Sprint:  37 (V1 switch-on), lane s37c; 58
 *
 * Nothing reaches any cluster: the surfnet has no datasource, and the rehearsal runs inside `isolateOrExit`'s namespace.
 */
import { readFileSync } from "node:fs";

import { createSolanaRpc, generateKeyPairSigner, type KeyPairSigner } from "@solana/kit";

import {
  configAddress,
  decodeGlobalConfig,
  SPL_TOKEN_PROGRAM_ID,
  USDC_MAINNET_MINT,
  type GlobalConfig,
  type SolanaRpc,
} from "@brot/sdk/read";
import { buildSetLimits, buildSetRoles, buildSetSwitches, buildSetUsdc } from "@brot/sdk/tx";

import { initializeConfig, readInitParams, readInitSections, setTeam } from "../deploy/initialize";
import { planFlip, planLines, type FlipRequest } from "../deploy/switch-names";
import { account, airdrop, expectOk, expectRefusal, rentFor, send, type Rpc, type Sent } from "../validator/rpc";
import { fixturePath, repoPath } from "../validator/repo-path";
import { setAccount } from "../validator/surfnet";
import { SOL, startLocalWorld } from "../validator/world";
import { writeAta, type UsdcWorld } from "./usdc-world";

export { SOL };
export const USD = 1_000_000n;
/** Every founders' gate answered: a local rehearsal opens what mainnet waits for (D4, decision 5, Q7, the devnet YES). */
const LOCAL_GATES = {
  d4HermesReady: true,
  cocreatorJudgeAnswered: true,
  stakeAtLeastYesRecorded: true,
  dbcGraduatedApproved: true,
};

export type SwitchWorld = UsdcWorld & {
  kit: SolanaRpc;
  feeRecipient: KeyPairSigner;
  team2: KeyPairSigner;
  creditsAuthority: KeyPairSigner;
  houseOpener: KeyPairSigner;
  voucherAuthority: KeyPairSigner;
  /** Every flip sent, its masks after, for the record. */
  flips: { label: string; featuresEnabled: number; kindsEnabled: number }[];
  refusals: string[];
};

export const say = (step: string, message: string) => console.log(`[${step}] ${message}`);
export function check(holds: boolean, message: string) {
  if (!holds) throw new Error(message);
  say("ok", message);
}

export async function readConfigOf(rpc: Rpc): Promise<GlobalConfig> {
  return decodeGlobalConfig((await account(rpc, await configAddress()))!);
}

/** A fresh wallet with `sol` SOL (and, when `usdc` is given, its USDC account holding that many units). */
export async function wallet(w: SwitchWorld, sol: bigint, usdc?: bigint): Promise<KeyPairSigner> {
  const signer = await generateKeyPairSigner();
  await airdrop(w.rpc, signer.address, sol * SOL);
  if (usdc !== undefined) await writeAta(w, signer.address, usdc);
  return signer;
}

/** `binary`: the devnet build (target/deploy, deploy/devnet's file) or the `mainnet` feature build (target/mainnet, deploy/mainnet's file). */
export async function startSwitchWorld(
  slotMs?: number,
  binary: "devnet" | "mainnet" = "devnet",
  start: typeof startLocalWorld = startLocalWorld, // a test passes a fake world (tests/ops/world-cleanup.test.ts)
): Promise<SwitchWorld> {
  const world = await start(binary === "mainnet" ? repoPath("target/mainnet/brot_markets.so") : undefined, slotMs);
  try {
    return await prepareWorld(world, binary);
  } catch (error) {
    world.surfnet.stop(); // a surfnet left running would hold its port and the machine's Surfpool slot for the rest of the process
    throw error;
  }
}

async function prepareWorld(
  world: Awaited<ReturnType<typeof startLocalWorld>>,
  binary: "devnet" | "mainnet",
): Promise<SwitchWorld> {
  const main = binary === "mainnet";
  const { rpc } = world;
  const keys = await Promise.all([1, 2, 3, 4, 5, 6, 7].map(() => generateKeyPairSigner()));
  const [admin, feeRecipient, team, team2, creditsAuthority, houseOpener, voucherAuthority] = keys as KeyPairSigner[];
  for (const s of keys) await airdrop(rpc, s.address, 100n * SOL);
  const file0 = repoPath(main ? "deploy/mainnet/init-params.mainnet.json" : "deploy/devnet/init-params.json");
  const params = readInitParams(file0);
  const file = readInitSections(file0);
  // Every switch off, as the mainnet deploy session ends; vouchers valid for a day (the floor), so one expires here.
  const sections = { ...file, switches: { kindsEnabled: 0, featuresEnabled: 0 } };
  const plan = { authority: world.upgradeAuthority, admin: admin!.address, feeRecipient: feeRecipient!.address };
  await initializeConfig(rpc, world.upgradeAuthority, { ...plan, params, sections });
  await setTeam(rpc, admin!, admin!, [team!.address, team2!.address], "local");
  const roles = {
    creditsAuthority: creditsAuthority!.address,
    houseOpener: houseOpener!.address,
    voucherAuthority: voucherAuthority!.address,
  };
  expectOk(
    await send(rpc, admin!, [await buildSetRoles({ admin: admin!, roles, cluster: binary })]),
    "admin_set_roles",
  );
  const limits = { ...file.limits, voucherValiditySecs: 86_400 };
  const { fornada } = await readConfigOf(rpc); // the setter takes the Fornada's limits too: kept as initialized
  expectOk(await send(rpc, admin!, [await buildSetLimits({ admin: admin!, limits, fornada })]), "admin_set_limits");
  const bytes = new Uint8Array(readFileSync(fixturePath("mint-usdc.bin")));
  const mint = USDC_MAINNET_MINT;
  await setAccount(rpc, mint, { lamports: await rentFor(rpc, 82), data: bytes, owner: SPL_TOKEN_PROGRAM_ID });
  expectOk(await send(rpc, admin!, [await buildSetUsdc({ admin: admin!, mint })]), "admin_set_usdc");
  const config = await readConfigOf(rpc);
  check(
    config.switches.featuresEnabled === 0 && config.switches.kindsEnabled === 0,
    "initialized with every switch off (features 0, kinds 0)",
  );
  return {
    ...{ rpc, admin: admin!, team: team!, team2: team2!, mint, stop: () => world.surfnet.stop() },
    ...{ kit: createSolanaRpc(rpc.url), feeRecipient: feeRecipient!, creditsAuthority: creditsAuthority! },
    ...{ houseOpener: houseOpener!, voucherAuthority: voucherAuthority!, flips: [], refusals: [] },
  };
}

/** One flip, planned from the live config by switch-flip.ts's planner and sent by the admin; checked read back. */
export async function flip(w: SwitchWorld, label: string, over: Partial<FlipRequest>) {
  const request: FlipRequest = { on: [], off: [], kindsOn: [], kindsOff: [], ...over };
  const config = await readConfigOf(w.rpc);
  const plan = planFlip(config.switches, request, LOCAL_GATES, { usdcMint: config.usdcMint, mainnet: false });
  for (const line of planLines(plan).slice(0, 2)) say("flip", `${label}: ${line}`);
  expectOk(await send(w.rpc, w.admin, [await buildSetSwitches({ admin: w.admin, switches: plan.after })]), label);
  const after = (await readConfigOf(w.rpc)).switches;
  check(
    after.featuresEnabled === plan.after.featuresEnabled && after.kindsEnabled === plan.after.kindsEnabled,
    `${label}: the config holds the planned masks`,
  );
  w.flips.push({ label, ...after });
}

/** The program refuses `sent` with `name` while its switch is off; recorded for the summary. */
export function refused(w: SwitchWorld, sent: Sent, name: string, label: string) {
  expectRefusal(sent, name, label);
  w.refusals.push(`${label}: ${name}`);
  say("ok", `${label} is refused (${name})`);
}
