/**
 * Purpose: devnet's stand-in for the offline rehearsal of `stack.sh up --cluster devnet` (Sprint 36, lane s36e): an
 *          OFFLINE Surfpool on the stack's own RPC and WebSocket ports (chain.ts), with brot-markets installed at its
 *          declared id on loader v3 and the config initialized from deploy/devnet/init-params.json as the deploy does
 *          (initialize.ts), a three-key team and the three roles, every key a throwaway of this run; it writes the
 *          keys' ADDRESSES.md in the deploy keys' own format, so the stack reads it as it reads the real one, then
 *          `ready`, and keeps the price accounts fresh until it is stopped. It never reaches any network.
 * Version: 0.1.0
 * Sprint:  36 (pre-beta verification), lane s36e
 *
 *   bun scripts/e2e-v5/devnet-standin.ts <folder>   (devnet-rehearse.sh runs it, inside its SURFPOOL=1 heavy job)
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { buildSetRoles } from "@brot/sdk/tx";

import { initializeConfig, readInitParams, readInitSections, setTeam } from "../deploy/initialize";
import { writeThrowawayKeypair } from "../validator/keys";
import { airdrop, expectOk, send } from "../validator/rpc";
import { installProgram, keepPricesFresh, startSurfnet } from "./chain";
import { PORTS } from "./ports";

const SOL = 1_000_000_000n;
const INIT_FILE = "deploy/devnet/init-params.json";
const ROLES = ["upgrade-authority", "admin", "fee-recipient", "team-1", "team-2", "team-3"] as const;
const OTHERS = ["credits-authority", "house-opener", "voucher-authority"] as const;

const dir = process.argv[2];
if (!dir) throw new Error("usage: devnet-standin.ts <folder>");
const log = (line: string) => console.log(`${new Date().toISOString()} ${line}`);

const chain = await startSurfnet(join(dir, "surfpool"));
const stop = () => {
  if (chain.child.exitCode === null) chain.child.kill("SIGKILL");
  process.exit(0);
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
const { rpc } = chain;
log(`surfpool ${chain.version} on 127.0.0.1:${PORTS.rpc} (WebSocket ${PORTS.ws}), offline: devnet's stand-in`);

const keysDir = join(dir, "keys");
mkdirSync(keysDir, { recursive: true, mode: 0o700 });
const keys = Object.fromEntries(
  await Promise.all(
    [...ROLES, ...OTHERS].map(
      async (name) => [name, await writeThrowawayKeypair(join(keysDir, `${name}.json`))] as const,
    ),
  ),
);
for (const signer of Object.values(keys)) await airdrop(rpc, signer.address, 20n * SOL);
await installProgram(rpc, keys["upgrade-authority"]!.address);
const plan = { authority: keys["upgrade-authority"]!, admin: keys.admin!.address };
const sections = readInitSections(INIT_FILE);
await initializeConfig(rpc, keys["upgrade-authority"]!, {
  ...{ ...plan, feeRecipient: keys["fee-recipient"]!.address, params: readInitParams(INIT_FILE), sections },
});
const team = [keys["team-1"]!.address, keys["team-2"]!.address, keys["team-3"]!.address];
await setTeam(rpc, keys.admin!, keys.admin!, team, "local");
const roles = {
  creditsAuthority: keys["credits-authority"]!.address,
  houseOpener: keys["house-opener"]!.address,
  voucherAuthority: keys["voucher-authority"]!.address,
};
expectOk(
  await send(rpc, keys.admin!, [await buildSetRoles({ admin: keys.admin!, roles, cluster: "devnet" })]),
  "admin_set_roles",
);
log("brot-markets installed, the config initialized, a three-key team and the three roles set");

const rows = Object.entries(keys).map(([name, s]) => `| ${name} | ${s.address} | keys/${name}.json |`);
const md = [
  "# stand-in keys (public addresses only)",
  "",
  "| Role | Address | Key file |",
  "| --- | --- | --- |",
  ...rows,
];
writeFileSync(join(keysDir, "ADDRESSES.md"), `${md.join("\n")}\n`, { mode: 0o600 });
writeFileSync(join(dir, "ready"), `${new Date().toISOString()}\n`);
log("ready");
await keepPricesFresh(rpc, log);
