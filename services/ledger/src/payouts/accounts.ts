/**
 * Purpose: the accounts a payout batch is planned from (Sprint 31): each address read at `finalized`, a hundred per
 *          call, with its lamports, size, executable flag, owner program and bytes (the bytes a token account or a mint
 *          is decoded from, payouts/usdc.ts); null for an account that does not exist. Reads only.
 * Version: 0.1.0 (the fix round: moved from plan.ts, with the owner and the bytes)
 * Sprint:  31 (the payout pipeline)
 */
import { address, getBase64Encoder } from "@solana/kit";
import type { SolanaRpc } from "@brot/sdk/read";

export type Account = { lamports: bigint; size: number; executable: boolean; owner: string; data: Uint8Array } | null;

export async function accountsOf(
  rpc: SolanaRpc,
  addresses: readonly string[],
  timeoutMs: number,
): Promise<Map<string, Account>> {
  const out = new Map<string, Account>();
  const unique = [...new Set(addresses)];
  for (let i = 0; i < unique.length; i += 100) {
    const slice = unique.slice(i, i + 100);
    const { value } = await rpc
      .getMultipleAccounts(
        slice.map((a) => address(a)),
        { encoding: "base64", commitment: "finalized" },
      )
      .send({ abortSignal: AbortSignal.timeout(timeoutMs) });
    value.forEach((a, j) => {
      if (!a) return void out.set(slice[j]!, null);
      const data = new Uint8Array(getBase64Encoder().encode(a.data[0]));
      out.set(slice[j]!, {
        ...{ lamports: BigInt(a.lamports), size: data.length, executable: a.executable },
        ...{ owner: a.owner as string, data },
      });
    });
  }
  return out;
}
