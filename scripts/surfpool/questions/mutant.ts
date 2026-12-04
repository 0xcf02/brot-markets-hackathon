/**
 * Purpose: the red team's mutants (Sprint 56, lane qp, the fix round), an OPT-IN switch of the harness: `QP_MUTANT=<name>` makes a run
 *          behave as a program that pays or charges someone wrong, to show the harness's checks FAIL it; with the variable unset every hook
 *          here does nothing. `overdebit`: every join also moves 0.5 SOL (5 USDC) from the baker into the vault, unbooked. `feerate`:
 *          right after the opening the pot's (or campaign's) fee rate and cap are doubled. `voidreason`: the pot's void reason is written
 *          as an outside cause while its Cake says MissedWindow. `pinunix` and `nopin` are in ./world.ts (the pinned epoch start written
 *          as the current Unix time, or not written at all).
 * Version: 0.1.0
 * Sprint:  56 (lane qp, fix round)
 */
import { AccountRole, address, type Address, type Instruction, type KeyPairSigner } from "@solana/kit";
import { ataAddress } from "@brot/sdk/tx";
import { PROGRAM_ID, vaultTokenAddress } from "@brot/sdk/read";
import { getPotDecoder, getPotEncoder } from "../../../packages/sdk/src/idl/generated/accounts/pot";
import { getCampaignDecoder, getCampaignEncoder } from "../../../packages/sdk/src/idl/generated/accounts/campaign";
import { account } from "../../validator/rpc";
import { setAccount } from "../../validator/surfnet";
import type { Rpc } from "../../validator/rpc";

export const MUTANT = process.env.QP_MUTANT ?? "";
const SYSTEM = address("11111111111111111111111111111111");
const TOKEN = address("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");

export async function overdebit(
  baker: KeyPairSigner,
  vault: Address,
  owner: Address,
  mint?: Address,
): Promise<Instruction[]> {
  if (MUTANT !== "overdebit") return [];
  if (!mint) {
    const data = new Uint8Array(12);
    const v = new DataView(data.buffer);
    v.setUint32(0, 2, true);
    v.setBigUint64(4, 500_000_000n, true);
    console.log(`[mutant] overdebit: ${baker.address} sends 0.5 SOL unbooked to ${vault}`);
    return [
      {
        programAddress: SYSTEM,
        accounts: [
          { address: baker.address, role: AccountRole.WRITABLE_SIGNER, signer: baker } as never,
          { address: vault, role: AccountRole.WRITABLE },
        ],
        data,
      },
    ];
  }
  const data = new Uint8Array(9);
  data[0] = 3;
  new DataView(data.buffer).setBigUint64(1, 5_000_000n, true);
  const from = await ataAddress(baker.address, mint);
  const to = await vaultTokenAddress(owner);
  console.log(`[mutant] overdebit: ${baker.address} sends 5 USDC unbooked to ${to}`);
  return [
    {
      programAddress: TOKEN,
      accounts: [
        { address: from, role: AccountRole.WRITABLE },
        { address: to, role: AccountRole.WRITABLE },
        { address: baker.address, role: AccountRole.READONLY_SIGNER, signer: baker } as never,
      ],
      data,
    },
  ];
}

export async function feerate(rpc: Rpc, at: Address, pot: boolean) {
  if (MUTANT !== "feerate") return;
  const a = (await account(rpc, at))!;
  if (pot) {
    const p = getPotDecoder().decode(a.data);
    const next = { ...p, feeBps: p.feeBps * 2, feeCapBps: Math.min(10_000, p.feeCapBps * 2) };
    console.log(`[mutant] feerate: pot fee ${p.feeBps}->${next.feeBps}, cap ${p.feeCapBps}->${next.feeCapBps}`);
    await setAccount(rpc, at, {
      lamports: a.lamports,
      data: new Uint8Array(getPotEncoder().encode(next)),
      owner: PROGRAM_ID,
    });
  } else {
    const c = getCampaignDecoder().decode(a.data) as any;
    const next = { ...c, feeBps: c.feeBps * 2 };
    console.log(`[mutant] feerate: campaign fee ${c.feeBps}->${next.feeBps}`);
    await setAccount(rpc, at, {
      lamports: a.lamports,
      data: new Uint8Array(getCampaignEncoder().encode(next)),
      owner: PROGRAM_ID,
    });
  }
}

/** QP_MUTANT=voidreason: the Pot's copy of a void's reason written as an outside cause while its Cake says MissedWindow. */
export async function voidreason(rpc: Rpc, at: Address, outside: number) {
  if (MUTANT !== "voidreason") return;
  const a = (await account(rpc, at))!;
  const p = getPotDecoder().decode(a.data);
  console.log(`[mutant] voidreason: pot void reason ${p.voidReason} -> ${outside} (outside cause), the Cake untouched`);
  await setAccount(rpc, at, {
    lamports: a.lamports,
    data: new Uint8Array(getPotEncoder().encode({ ...p, voidReason: outside } as never)),
    owner: PROGRAM_ID,
  });
}
