/**
 * Purpose: what the switches rehearsal's settlement half reads and counts (scripts/surfpool/switches-settle.ts; Sprint
 *          37 lane s37c and its fix round): every account the program owns with its tag and bytes, the token accounts
 *          a USDC campaign may move units through, the lamports and units counted over every wallet the rehearsal made,
 *          those program accounts and those token accounts, and the keeper's own cycle context over the surfnet
 *          (settlement on or off, every v5 step, retries at once, a reserved payout retried at the next cycle).
 * Version: 0.1.0 (moved out of switches-settle.ts in the fix round)
 * Sprint:  37 (V1 switch-on), lane s37c
 */
import type { Address, KeyPairSigner } from "@solana/kit";

import { ACCOUNT_TAG, escrowAddress, feeVaultTokenAddress, PROGRAM_ID, vaultTokenAddress } from "@brot/sdk/read";
import { ataAddress } from "@brot/sdk/tx";

import { Backoff, DailyClock } from "../../services/keeper/src/backoff";
import type { CycleContext } from "../../services/keeper/src/cycle";
import { createUsdcState } from "../../services/keeper/src/usdc-state";
import { SDK_V5_BUILDERS } from "../../services/keeper/src/v5-builders";
import { account, balance } from "../validator/rpc";
import type { Made } from "./switches-acts";
import type { SwitchWorld } from "./switches-world";
import { units } from "./usdc-world";

const TAG_NAMES = new Map(Object.entries(ACCOUNT_TAG).map(([name, tag]) => [tag as number, name]));
type ProgramAccount = { pubkey: string; account: { lamports: number | bigint; data: [string, string] } };
export type Owned = { address: Address; lamports: bigint; tag: string; data: Uint8Array };

/** Every account the program owns: its address, lamports, tag name ("none" for a data-less vault) and bytes. */
export async function programAccounts(w: SwitchWorld): Promise<Owned[]> {
  const list = await w.rpc.call<ProgramAccount[]>("getProgramAccounts", [PROGRAM_ID, { encoding: "base64" }]);
  return list.map((a) => {
    const data = new Uint8Array(Buffer.from(a.account.data[0], "base64"));
    const tag = data.length ? (TAG_NAMES.get(data[0]!) ?? "?") : "none";
    return { address: a.pubkey as Address, lamports: BigInt(a.account.lamports), tag, data };
  });
}

/** Every wallet that may be paid: the rehearsal's own and the fee recipient. */
export const walletsOf = (w: SwitchWorld, made: Made) =>
  [...new Set([...made.parties, w.feeRecipient.address])] as Address[];

/** The token accounts the USDC campaigns may move units through: vaults, escrows, every party's and the fee side's. */
export async function tokenAccounts(w: SwitchWorld, made: Made) {
  const parties = walletsOf(w, made);
  const out = [await feeVaultTokenAddress(w.mint), ...(await Promise.all(parties.map((p) => ataAddress(p, w.mint))))];
  for (const c of made.campaigns.filter((c) => c.usdc)) {
    out.push(await vaultTokenAddress(c.campaign));
    for (const p of parties) out.push(await escrowAddress(c.campaign, p, w.mint));
  }
  return [...new Set(out)];
}

/** The counted lamports and units: wallets, program accounts, token accounts. */
export async function money(w: SwitchWorld, made: Made, tokens: Address[]) {
  let lamports = 0n;
  for (const a of walletsOf(w, made)) lamports += await balance(w.rpc, a);
  for (const a of await programAccounts(w)) lamports += a.lamports;
  let usdc = 0n;
  for (const t of tokens) {
    lamports += (await account(w.rpc, t))?.lamports ?? 0n;
    usdc += await units(w, t);
  }
  return { lamports, usdc };
}

/** The keeper's cycle context over the surfnet: settlement on or off, every v5 step, retries at once. */
export function keeperContext(w: SwitchWorld, payer: KeyPairSigner, settle: boolean): CycleContext {
  return {
    landing: {
      ...{ rpc: w.kit, payer, fees: { floor: 0n, ceiling: 1_000_000n, maxLamports: 1_000_000n }, batchMax: 6 },
      timing: { rebroadcastMs: 1_000, maxWaitMs: 30_000 },
    },
    settle: {
      ...{ enabled: settle, backoff: new Backoff(0, 0), claims: new DailyClock(0), sweepMinLamports: 0n },
      ...{ log: () => {}, usdc: createUsdcState(), v5: SDK_V5_BUILDERS },
    },
    watch: null,
    pyth: null,
  };
}
