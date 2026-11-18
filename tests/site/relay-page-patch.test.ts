/**
 * Purpose: bug #10 (2026-11-17). A page script that defines `BigInt.prototype.toJSON` (a browser extension's shim) made
 *          Kit write every bigint parameter as a string, because JSON.stringify calls `toJSON` before Kit's replacer:
 *          the relay refused the campaign page's two lists (four tries each, the eight refusals a minute the relay
 *          counted for the reporter) and the rent read a join makes after its simulation, so the prizes could not be
 *          loaded and every entry ended in "The transaction failed" before the wallet opened. Kit's bare client still
 *          does (the first test keeps the cause on record); the site's, the SDK's `rpcFor`, writes plain numbers and
 *          passes. The site's own list code and the SDK's rent read, through the real relay to a fake upstream.
 *          Filter: `bun test tests/site -t "a page's BigInt"`.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (bug #10, 2026-11-17)
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createSolanaRpc, type Address } from "@solana/kit";
import { ACCOUNT_LEN, rentExemptMinimum, type SolanaRpc } from "@brot/sdk/read";

import { listSponsors, listVouchersOf } from "../../app/features/campaign-page/v5-reads";
import { setup, siteRpc } from "../../services/rpc/tests/kit";

const CAMPAIGN = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin" as Address;
const BAKER = "Fg6PaFpoGXkYsidMpWTK6W2BeZ7FEfcYkg476zPFsLnS" as Address;
const RENT = 2_004_480;
const now = { sleep: async () => undefined };

type Patchable = { toJSON?: (this: bigint) => string };
const bigintProto = BigInt.prototype as unknown as Patchable;

let restore: (() => void) | null = null;
beforeEach(() => {
  expect(bigintProto.toJSON).toBeUndefined();
  // What the extension does before the page's own scripts run.
  bigintProto.toJSON = function () {
    return this.toString();
  };
});
afterEach(() => {
  delete bigintProto.toJSON;
  restore?.();
  restore = null;
});

/** `make`'s client, its every call posted into the relay; `refused` counts the calls the relay answered with an error. */
function through(make?: (url: string) => SolanaRpc) {
  const relay = setup({
    answer: (call) => ({ result: call.method === "getMinimumBalanceForRentExemption" ? RENT : [] }),
  });
  const refused: string[] = [];
  const counted = async (request: Request) => {
    const method = (JSON.parse(await request.clone().text()) as { method: string }).method;
    const response = await relay.relay(request);
    if ("error" in ((await response.clone().json()) as object)) refused.push(method);
    return response;
  };
  const site = siteRpc(counted, make);
  restore = site.restore;
  return { relay, rpc: site.rpc, refused };
}

describe("a page's BigInt.prototype.toJSON", () => {
  test("Kit's bare client writes the bigints as strings, and the relay refuses the lists and the rent (the cause)", async () => {
    const { relay, rpc, refused } = through((url) => createSolanaRpc(url));
    await expect(listSponsors(rpc, CAMPAIGN, now)).rejects.toThrow();
    await expect(listVouchersOf(rpc, BAKER, now)).rejects.toThrow();
    await expect(rentExemptMinimum(rpc, ACCOUNT_LEN.join)).rejects.toThrow(/size/);
    expect(refused).toEqual([...Array(8).fill("getProgramAccounts"), "getMinimumBalanceForRentExemption"]);
    expect(relay.calls).toEqual([]);
  });

  test("the site's client writes them as numbers: both lists and the rent pass", async () => {
    const { relay, rpc, refused } = through();
    expect(await listSponsors(rpc, CAMPAIGN, now)).toEqual([]);
    expect(await listVouchersOf(rpc, BAKER, now)).toEqual([]);
    expect(await rentExemptMinimum(rpc, ACCOUNT_LEN.join)).toBe(BigInt(RENT));
    expect(refused).toEqual([]);
    expect(relay.calls.map((c) => c.method)).toEqual([
      "getProgramAccounts",
      "getProgramAccounts",
      "getMinimumBalanceForRentExemption",
    ]);
    expect(relay.calls[2].params[0]).toBe(ACCOUNT_LEN.join);
  });
});
