/**
 * Purpose: where a mint's picture is described, read on-chain through the SDK (Sprint 43 §7.2, items 2 and 4): one
 *          getMultipleAccounts of the mint and its Metaplex metadata PDA; the mint must be a mint, classic or
 *          Token-2022 (`isMintAccount`), so a request can name a mint only, never a URL or another account; then the
 *          uri of its own TokenMetadata extension, else of its Metaplex metadata (`tokenMetadataOf`, owner first). The
 *          uri must be UTF-8 and not empty. The URL rules are url.ts's, applied after. The RPC read gives up after
 *          4 s (the security review, M1), so a hung provider cannot hold a fetch slot.
 * Version: 0.1.1 (the security review: the RPC's time limit; 0.1.0, the read)
 * Sprint:  43 (the token beside its ticker)
 */
import { fetchRawMany, isMintAccount, tokenMetadataAddress, tokenMetadataOf, type SolanaRpc } from "@brot/sdk/read";

import { IconRefused } from "./guarded-get";

export const RPC_TIMEOUT_MS = 4_000;
export type ReadUri = (mint: string) => Promise<string>;

/** The metadata uri of `mint`; throws `IconRefused` (`not_mint`, `no_metadata` or `rpc`). */
export function createUriReader(rpc: SolanaRpc, timeoutMs = RPC_TIMEOUT_MS): ReadUri {
  return async (mint) => {
    let accounts;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error("late")), timeoutMs)));
    try {
      accounts = await Promise.race([fetchRawMany(rpc, [mint, await tokenMetadataAddress(mint)]), late]);
    } catch {
      throw new IconRefused("rpc");
    } finally {
      clearTimeout(timer);
    }
    const [account, metadata] = accounts;
    if (!isMintAccount(account)) throw new IconRefused("not_mint");
    const fields = tokenMetadataOf(mint, { mint: account, metadata });
    if (!fields || fields.uri.length === 0) throw new IconRefused("no_metadata");
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(fields.uri);
    } catch {
      throw new IconRefused("no_metadata");
    }
  };
}
