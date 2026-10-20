/**
 * Purpose: the platform's wallets as the chain holds them now, read in the browser through the site's RPC by the SDK
 *          (public data, the same reads as /record's live keys): the program's upgrade authority (ProgramData), the
 *          config's admin, pending admin, fee recipient and team keys, and the fee vault (the program's PDA where
 *          `collect_fee` puts Brot's part until `sweep_fees`), each with its SOL balance; plus the config's state
 *          (entries running or halted, the parameters' version, the open campaigns). Without React.
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
import { address, type Address } from "@solana/kit";

import {
  configAddress,
  decodeGlobalConfig,
  feeVaultAddress,
  fetchRaw,
  readProgramDeploy,
  teamOf,
  type GlobalConfig,
  type SolanaRpc,
} from "@/lib/brot";

export type WalletRole = "Upgrade authority" | "Admin" | "Pending admin" | "Fee recipient" | "Fee vault" | "Team key";
export type PlatformWallet = { role: WalletRole; address: Address; lamports: bigint | null; note: string };
export type Platform = {
  config: GlobalConfig;
  configAddress: Address;
  wallets: PlatformWallet[];
  entriesHalted: boolean;
};

const ZERO = "11111111111111111111111111111111";

const NOTE: Record<WalletRole, string> = {
  "Upgrade authority": "Replaces the program's code. Goes to the 2-of-3 multisig in Sprint 16.",
  Admin: "Changes the fee recipient, the team, the creation parameters; ends a pause.",
  "Pending admin": "Named by the admin; becomes the admin when it accepts.",
  "Fee recipient": "Where sweep_fees sends the fee vault.",
  "Fee vault": "The program's account holding Brot's collected fees until they are swept.",
  "Team key": "Opens campaigns for free, reviews results, pauses entries.",
};

/** Balances of `addresses` in one call, lamports only (no data); null for an account that does not exist. */
async function balances(rpc: SolanaRpc, addresses: readonly Address[]): Promise<(bigint | null)[]> {
  const { value } = await rpc
    .getMultipleAccounts([...addresses], { encoding: "base64", dataSlice: { offset: 0, length: 0 } })
    .send();
  return value.map((account) => (account ? BigInt(account.lamports) : null));
}

export async function readPlatform(rpc: SolanaRpc): Promise<Platform> {
  const at = await configAddress();
  const [raw, deploy, vault] = await Promise.all([fetchRaw(rpc, at), readProgramDeploy(rpc), feeVaultAddress()]);
  if (!raw) throw new Error("The program's config does not exist on this cluster");
  const config = decodeGlobalConfig(raw);
  const roles: { role: WalletRole; address: Address }[] = [
    ...(deploy.upgradeAuthority ? [{ role: "Upgrade authority" as const, address: deploy.upgradeAuthority }] : []),
    { role: "Admin", address: config.admin },
    ...(config.pendingAdmin !== ZERO ? [{ role: "Pending admin" as const, address: config.pendingAdmin }] : []),
    { role: "Fee recipient", address: config.feeRecipient },
    { role: "Fee vault", address: vault },
    ...teamOf(config).map((key) => ({ role: "Team key" as const, address: address(key) })),
  ];
  const lamports = await balances(
    rpc,
    roles.map((r) => r.address),
  );
  return {
    config,
    configAddress: at,
    wallets: roles.map((r, i) => ({ ...r, lamports: lamports[i], note: NOTE[r.role] })),
    entriesHalted: Number(config.operatingLevel) !== 0,
  };
}
