/**
 * Purpose: the v5 stack's world (Sprint 36 lane s36b): the run's keys, each generated per run as a Solana CLI keypair
 *          file under `~/.cache/bt-qa/<run>/keys/` (mode 0600, never in the repository), every one funded on the local
 *          surfnet; the config initialized from deploy/devnet/init-params.json by the deploy script's own
 *          `initializeConfig`, the team set (two keys), the three roles each on its own key; and, with the V1 switches
 *          on, the test kit's convention (tests/brot/config-defaults.ts: USDC, CO_CREATOR and FORNADA, bits 8 to 10) set
 *          by the admin, then the real USDC mint's captured bytes written at its address and set by the admin, as
 *          scripts/surfpool/usdc-world.ts does. `world.json` records every public address for the services and the pass.
 * Version: 0.1.0
 * Sprint:  36 (pre-beta verification), lane s36b
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import type { KeyPairSigner } from "@solana/kit";
import { configAddress, decodeGlobalConfig, SPL_TOKEN_PROGRAM_ID, USDC_MAINNET_MINT } from "@brot/sdk/read";
import { buildSetRoles, buildSetSwitches, buildSetUsdc } from "@brot/sdk/tx";

import { initializeConfig, readInitParams, readInitSections, setTeam } from "../deploy/initialize";
import { writeThrowawayKeypair } from "../validator/keys";
import { account, airdrop, expectOk, rentFor, send, type Rpc } from "../validator/rpc";
import { setAccount } from "../validator/surfnet";

export const SOL = 1_000_000_000n;
const INIT_FILE = "deploy/devnet/init-params.json";
/** The test kit's V1 switches (tests/brot/config-defaults.ts, `BROT_V1_SWITCHES=on`): USDC, CO_CREATOR, FORNADA. */
export const V1_BITS = 256 | 512 | 1_024;

/** Every key of a run and the SOL each starts with (the creator pays a Bakery, about 84 SOL at the captured price). */
export const KEYS: Record<string, bigint> = {
  "upgrade-authority": 10n,
  admin: 100n,
  "fee-recipient": 1n,
  team1: 50n,
  team2: 50n,
  "credits-authority": 20n,
  "house-opener": 20n,
  "voucher-authority": 50n,
  keeper: 100n,
  creator: 500n,
  kol: 100n,
  sponsor: 100n,
  seeder: 100n,
  "baker-yes": 50n,
  "baker-no": 50n,
  "baker-turbo": 50n,
  "baker-voucher": 5n,
  viewer: 5n,
  cocreator: 20n,
  "usdc-baker": 20n,
};

export type World = {
  run: string;
  mode: "off" | "on";
  keysDir: string;
  addresses: Record<string, string>;
  usdcMint: string | null;
  featuresEnabled: number;
  kindsEnabled: number;
  genesisHash: string;
};

/** Generates and funds every key; returns the signers by name. The upgrade authority's file exists already. */
export async function makeKeys(rpc: Rpc, keysDir: string): Promise<Record<string, KeyPairSigner>> {
  mkdirSync(keysDir, { recursive: true, mode: 0o700 });
  const out: Record<string, KeyPairSigner> = {};
  for (const [name, sol] of Object.entries(KEYS)) {
    out[name] = await writeThrowawayKeypair(join(keysDir, `${name}.json`));
    await airdrop(rpc, out[name]!.address, sol * SOL);
  }
  return out;
}

const configOf = async (rpc: Rpc) => decodeGlobalConfig((await account(rpc, await configAddress()))!);

/** The config, the team, the roles; with `mode` on, the V1 switches and the USDC mint. */
export async function initialize(rpc: Rpc, keys: Record<string, KeyPairSigner>, mode: "off" | "on") {
  const k = (name: string) => keys[name]!;
  const params = readInitParams(INIT_FILE);
  const sections = readInitSections(INIT_FILE);
  const plan = {
    authority: k("upgrade-authority"),
    admin: k("admin").address,
    feeRecipient: k("fee-recipient").address,
  };
  await initializeConfig(rpc, k("upgrade-authority"), { ...plan, params, sections });
  await setTeam(rpc, k("admin"), k("admin"), [k("team1").address, k("team2").address], "local");
  const roles = {
    creditsAuthority: k("credits-authority").address,
    houseOpener: k("house-opener").address,
    voucherAuthority: k("voucher-authority").address,
  };
  expectOk(
    await send(rpc, k("admin"), [await buildSetRoles({ admin: k("admin"), roles, cluster: "devnet" })]),
    "admin_set_roles",
  );
  let usdcMint: string | null = null;
  if (mode === "on") {
    const read = await configOf(rpc);
    const switches = { ...read.switches, featuresEnabled: read.switches.featuresEnabled | V1_BITS };
    expectOk(await send(rpc, k("admin"), [await buildSetSwitches({ admin: k("admin"), switches })]), "set_switches");
    const bytes = new Uint8Array(readFileSync("tests/fixtures/mint-usdc.bin"));
    const lamports = await rentFor(rpc, 82);
    await setAccount(rpc, USDC_MAINNET_MINT, { lamports, data: bytes, owner: SPL_TOKEN_PROGRAM_ID });
    const ix = await buildSetUsdc({ admin: k("admin"), mint: USDC_MAINNET_MINT });
    expectOk(await send(rpc, k("admin"), [ix]), "admin_set_usdc");
    usdcMint = USDC_MAINNET_MINT;
  }
  const config = await configOf(rpc);
  return { usdcMint, featuresEnabled: config.switches.featuresEnabled, kindsEnabled: config.switches.kindsEnabled };
}

export function writeWorld(dir: string, world: World) {
  writeFileSync(join(dir, "world.json"), `${JSON.stringify(world, null, 2)}\n`);
}

export const readWorld = (dir: string): World => JSON.parse(readFileSync(join(dir, "world.json"), "utf8"));
