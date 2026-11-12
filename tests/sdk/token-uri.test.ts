/**
 * Purpose: what the icon service reads of a token, through the SDK, on real mainnet bytes (tests/fixtures): the
 *          metadata's uri beside its symbol (WIF's IPFS link through Metaplex, USDC's empty one, PYUSD's and a pool
 *          token's from their own Token-2022 extension), and the mint check that keeps a request to a mint: classic and
 *          Token-2022 mints pass, a token account, a metadata account, a cut or uninitialized mint do not.
 *          Filter: `bun test tests/ -t "a token's uri"`.
 * Version: 0.1.0
 * Sprint:  43 (the token beside its ticker)
 */
import { describe, expect, test } from "bun:test";

import {
  isMintAccount,
  readMetadataFields,
  readToken2022Fields,
  tokenMetadataOf,
  tokenSymbolOf,
  type FetchedAccount,
} from "@brot/sdk/read";

import { FIXTURES, fixtureBytes } from "../brot/readers";

const WIF = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

const fetched = (name: string, data = fixtureBytes(name)): FetchedAccount => ({
  address: FIXTURES[name].address,
  owner: FIXTURES[name].owner,
  data,
});
const text = (bytes: Uint8Array | null | undefined) => (bytes ? String.fromCharCode(...bytes) : null);

describe("a token's uri", () => {
  test("Metaplex metadata gives the uri after the symbol, padding dropped; USDC's is empty", () => {
    const wif = fetched("metadata-wif");
    const fields = readMetadataFields(wif.owner, wif.data, WIF);
    expect(text(fields.symbol)).toBe("$WIF");
    expect(text(fields.uri)).toBe(
      "https://bafkreihwqhounu3cdwgvk2gc2dqcinpntlccbo3xcy4xuerd24yndldl5q.ipfs.nftstorage.link",
    );
    const usdc = fetched("metadata-usdc");
    expect(readMetadataFields(usdc.owner, usdc.data, USDC).uri.length).toBe(0);
  });

  test("a Token-2022 mint's own extension gives its uri; the choice of place is the symbol's", () => {
    for (const name of ["mint-pyusd", "pool-mint-t22-meta"]) {
      const mint = fetched(name);
      const own = readToken2022Fields(mint.owner, mint.data, mint.address);
      expect(own).not.toBeNull();
      const chosen = tokenMetadataOf(mint.address, { mint, metadata: null });
      expect(text(chosen?.uri)).toBe(text(own!.uri));
      expect(text(chosen?.symbol)).toBe(text(tokenSymbolOf(mint.address, { mint, metadata: null })));
    }
    const wifMint = fetched("mint-wif");
    expect(text(tokenMetadataOf(WIF, { mint: wifMint, metadata: fetched("metadata-wif") })?.uri)).toContain("ipfs");
    expect(tokenMetadataOf(WIF, { mint: wifMint, metadata: null })).toBeNull();
  });

  test("only an initialized mint, classic or Token-2022, is a mint", () => {
    for (const name of ["mint-wif", "mint-bonk", "mint-usdc", "mint-pyusd", "pool-mint-t22-meta", "pool-mint-t22-fee"])
      expect(isMintAccount(fetched(name))).toBe(true);
    for (const name of ["metadata-wif", "pool-cpmm-sol-active-vault0", "pool-cpmm-sol-active"])
      expect(isMintAccount(fetched(name))).toBe(false);
    const wif = fetched("mint-wif");
    const uninitialized = wif.data.slice();
    uninitialized[45] = 0;
    expect(isMintAccount({ ...wif, data: uninitialized })).toBe(false);
    expect(isMintAccount({ ...wif, data: wif.data.slice(0, 81) })).toBe(false);
    expect(isMintAccount({ ...wif, owner: "11111111111111111111111111111111" })).toBe(false);
    const pyusd = fetched("mint-pyusd");
    const asAccount = pyusd.data.slice();
    asAccount[165] = 2; // Token-2022's account type for a token account
    expect(isMintAccount({ ...pyusd, data: asAccount })).toBe(false);
    const multisig = new Uint8Array(355); // a Token-2022 multisig whose signer keys put 1 at bytes 45 and 165
    multisig[45] = 1;
    multisig[165] = 1;
    expect(isMintAccount({ ...pyusd, data: multisig })).toBe(false);
    expect(isMintAccount(null)).toBe(false);
  });
});
