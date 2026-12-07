/**
 * Purpose: the world of the Surfpool USDC cycle (Sprint 29b, scripts/surfpool/usdc-cycle.ts): an offline surfnet in a
 *          loopback-only namespace with brot-markets installed and its config initialized from the devnet init file,
 *          the USDC and CO_CREATOR switches on, the real USDC mint written from its captured mainnet bytes
 *          (tests/fixtures/mint-usdc.bin, read-only) and set by the admin; token accounts written in place with test
 *          balances, frozen and thawed in place as USDC's freeze authority would; and the reads the cycle checks.
 * Version: 0.0.2 (Sprint 58, lane qw: the mint fixture and the init file resolve from the file, not the cwd; 0.0.1)
 * Sprint:  29b (USDC: the escrow, the co-creator's full split and a changeable mint); 58
 *
 * Nothing reaches any cluster: the surfnet has no datasource, and `isolateOrExit` (called by the cycle) keeps the
 * process off every network but loopback. No key of USDC's authorities exists here: balances and the freeze are the
 * only things written by hand, and every move is the SPL Token program's, through brot-markets.
 */
import { readFileSync } from "node:fs";

import { generateKeyPairSigner, getAddressEncoder, type Address, type KeyPairSigner } from "@solana/kit";

import {
  configAddress,
  decodeCampaign,
  decodeGlobalConfig,
  SPL_TOKEN_PROGRAM_ID,
  SYSTEM_PROGRAM_ID,
  USDC_MAINNET_MINT,
} from "@brot/sdk/read";
import { ataAddress, buildSetRoles, buildSetSwitches, buildSetUsdc } from "@brot/sdk/tx";

import { initializeConfig, readInitParams, readInitSections, setTeam } from "../deploy/initialize";
import { account, airdrop, expectOk, rentFor, send, type Rpc } from "../validator/rpc";
import { setAccount } from "../validator/surfnet";
import { fixturePath, repoPath } from "../validator/repo-path";
import { SOL, startLocalWorld } from "../validator/world";

export { SOL };
/** One US$ in USDC units. */
export const USD = 1_000_000n;
/** USDC (bit 8) and CO_CREATOR (bit 9), the V1 switches (V5-PROGRAM-SPEC section 6.1). */
const V1_SWITCHES = 256 | 512;

export type UsdcWorld = {
  rpc: Rpc;
  admin: KeyPairSigner;
  team: KeyPairSigner;
  mint: Address;
  stop: () => void;
};

/** The surfnet, the program and its config, the V1 switches on, the real USDC mint set by the admin. */
export async function startUsdcWorld(): Promise<UsdcWorld> {
  const world = await startLocalWorld();
  const { rpc } = world;
  const [admin, team, voucherAuthority] = await Promise.all([1, 2, 3].map(() => generateKeyPairSigner()));
  for (const s of [admin, team, voucherAuthority]) await airdrop(rpc, s.address, 100n * SOL);
  const params = readInitParams(repoPath("deploy/devnet/init-params.json"));
  const sections = readInitSections(repoPath("deploy/devnet/init-params.json"));
  const plan = { authority: world.upgradeAuthority, admin: admin.address, feeRecipient: admin.address };
  await initializeConfig(rpc, world.upgradeAuthority, { ...plan, params, sections });
  await setTeam(rpc, admin, admin, [team.address], "local");
  const roles = {
    creditsAuthority: SYSTEM_PROGRAM_ID,
    houseOpener: SYSTEM_PROGRAM_ID,
    voucherAuthority: voucherAuthority.address,
  };
  expectOk(await send(rpc, admin, [await buildSetRoles({ admin, roles, cluster: "devnet" })]), "admin_set_roles");
  const read = decodeGlobalConfig((await account(rpc, await configAddress()))!);
  const switches = { ...read.switches, featuresEnabled: read.switches.featuresEnabled | V1_SWITCHES };
  expectOk(await send(rpc, admin, [await buildSetSwitches({ admin, switches })]), "admin_set_switches");
  // The real mint's bytes as mainnet holds them (decimals 6, initialized, its authorities Circle's).
  const bytes = new Uint8Array(readFileSync(fixturePath("mint-usdc.bin")));
  await setAccount(rpc, USDC_MAINNET_MINT, {
    lamports: await rentFor(rpc, 82),
    data: bytes,
    owner: SPL_TOKEN_PROGRAM_ID,
  });
  expectOk(await send(rpc, admin, [await buildSetUsdc({ admin, mint: USDC_MAINNET_MINT })]), "admin_set_usdc");
  return { rpc, admin, team, mint: USDC_MAINNET_MINT, stop: () => world.surfnet.stop() };
}

/** A token account's 165 bytes: `mint`, `owner`, `amount`, `state` (1 initialized, 2 frozen). */
function tokenBytes(mint: Address, owner: Address, amount: bigint, state: number): Uint8Array {
  const key = getAddressEncoder();
  const bytes = new Uint8Array(165);
  bytes.set(key.encode(mint), 0);
  bytes.set(key.encode(owner), 32);
  new DataView(bytes.buffer).setBigUint64(64, amount, true);
  bytes[108] = state;
  return bytes;
}

/** Writes `owner`'s ATA holding `units` (a test balance), in `state` (2 frozen). Returns the ATA. */
export async function writeAta(w: UsdcWorld, owner: Address, units: bigint, state = 1): Promise<Address> {
  const ata = await ataAddress(owner, w.mint);
  const lamports = await rentFor(w.rpc, 165);
  await setAccount(w.rpc, ata, {
    lamports,
    data: tokenBytes(w.mint, owner, units, state),
    owner: SPL_TOKEN_PROGRAM_ID,
  });
  return ata;
}

/** Freezes (2) or thaws (1) `owner`'s ATA in place, its balance kept: what USDC's freeze authority would do. */
export async function setAtaState(w: UsdcWorld, owner: Address, state: number) {
  await writeAta(w, owner, await units(w, await ataAddress(owner, w.mint)), state);
}

/** The units a token account holds; 0 when it does not exist. */
export async function units(w: UsdcWorld, at: Address): Promise<bigint> {
  const found = await account(w.rpc, at);
  if (!found || found.data.length !== 165) return 0n;
  return new DataView(found.data.buffer, found.data.byteOffset).getBigUint64(64, true);
}

/** An account's lamports; 0 when it does not exist. */
export const lamportsOf = async (w: UsdcWorld, at: Address) => (await account(w.rpc, at))?.lamports ?? 0n;

/** A fresh wallet with `sol` SOL and `usdc` units in its ATA. */
export async function wallet(w: UsdcWorld, sol: bigint, usdc: bigint): Promise<KeyPairSigner> {
  const signer = await generateKeyPairSigner();
  await airdrop(w.rpc, signer.address, sol * SOL);
  await writeAta(w, signer.address, usdc);
  return signer;
}

/** A step's line, a check that throws with its message, a USDC amount in words, the campaign as stored. */
export const say = (step: string, message: string) => console.log(`[${step}] ${message}`);
export function check(holds: boolean, message: string) {
  if (!holds) throw new Error(message);
  say("ok", message);
}
export const usd = (units: bigint) => `${units / USD}.${(units % USD).toString().padStart(6, "0")} USDC`;
export const readCampaign = async (w: UsdcWorld, campaign: Address) =>
  decodeCampaign((await account(w.rpc, campaign))!);
