/**
 * Purpose: the site's two lists reach the chain through brot-rpc (Sprint 36 lane s36f1, the pre-beta pass's F1): the
 *          campaign page's added prizes and a wallet's vouchers (`app/features/campaign-page/v5-reads.ts`, read by the
 *          campaign page, the entry's "Pay with a voucher" and `/crumbs`), called with the site's own code over a kit
 *          transport that posts each call into the relay, which forwards it to a fake upstream. Before the fix the relay
 *          refused `getProgramAccounts` and both lists threw. Filter: `bun test tests/site -t "through the relay"`.
 * Version: 0.1.0
 * Sprint:  36 (pre-beta verification), fix lane s36f1
 */
import { afterEach, describe, expect, test } from "bun:test";
import { getBase64Decoder, type Address } from "@solana/kit";
import { ACCOUNT_TAG, Currency, LAYOUT_VERSION, PROGRAM_ID } from "@brot/sdk/read";

import { getPrizeSponsorEncoder } from "../../packages/sdk/src/idl/generated/accounts/prizeSponsor";
import { getVoucherEncoder } from "../../packages/sdk/src/idl/generated/accounts/voucher";
import { listSponsors, listVouchersOf } from "../../app/features/campaign-page/v5-reads";
import { setup, siteRpc, type Answer } from "../../services/rpc/tests/kit";

const CAMPAIGN = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin" as Address;
const BAKER = "Fg6PaFpoGXkYsidMpWTK6W2BeZ7FEfcYkg476zPFsLnS" as Address;
const LOADER = "So11111111111111111111111111111111111111112" as Address;

const b64 = (bytes: Uint8Array) => getBase64Decoder().decode(bytes);
const listed = (pubkey: Address, data: Uint8Array) => ({
  pubkey,
  account: {
    owner: PROGRAM_ID,
    lamports: 2_000_000,
    executable: false,
    rentEpoch: 0,
    space: data.length,
    data: [b64(data), "base64"],
  },
});

let restore: (() => void) | null = null;
afterEach(() => restore?.());

/** The site's kit client (the SDK's `rpcFor`, as `app/lib/rpc.ts` builds it), its every call posted into the relay. */
function siteThrough(answer: Answer) {
  const relay = setup({ answer });
  const site = siteRpc(relay.relay);
  restore = site.restore;
  return { relay, rpc: site.rpc };
}

describe("the site's lists through the relay", () => {
  test("the campaign page's added prizes are listed through brot-rpc", async () => {
    const prize = getPrizeSponsorEncoder().encode({
      tag: ACCOUNT_TAG.prizeSponsor,
      version: LAYOUT_VERSION.prizeSponsor,
      bump: 255,
      campaign: CAMPAIGN,
      sponsor: BAKER,
      usd: 500,
      prizeLamports: 3_000_000_000n,
      brotLamports: 300_000_000n,
      addedAt: 1_800_000_000n,
      settled: false,
      reserved: new Uint8Array(28),
    });
    const { relay, rpc } = siteThrough(() => ({ result: [listed(LOADER, new Uint8Array(prize))] }));
    const sponsors = await listSponsors(rpc, CAMPAIGN);
    expect(sponsors.map((s) => [s.campaign, s.sponsor, s.prizeLamports])).toEqual([[CAMPAIGN, BAKER, 3_000_000_000n]]);
    expect(relay.calls.map((c) => c.method)).toEqual(["getProgramAccounts"]);
  });

  test("a wallet's vouchers, for 'Pay with a voucher' and /crumbs, are listed through brot-rpc", async () => {
    const voucher = getVoucherEncoder().encode({
      tag: ACCOUNT_TAG.voucher,
      version: LAYOUT_VERSION.voucher,
      bump: 254,
      baker: BAKER,
      lamports: 100_000_000n,
      expiresAt: 1_900_000_000n,
      loadedBy: LOADER,
      nonce: 1n,
      currency: Currency.Sol,
      reserved: new Uint8Array(4),
    });
    const { relay, rpc } = siteThrough(() => ({ result: [listed(CAMPAIGN, new Uint8Array(voucher))] }));
    const vouchers = await listVouchersOf(rpc, BAKER);
    expect(vouchers.map((v) => [v.address, v.voucher.baker, v.voucher.lamports])).toEqual([
      [CAMPAIGN, BAKER, 100_000_000n],
    ]);
    expect(relay.calls.map((c) => c.method)).toEqual(["getProgramAccounts"]);
  });
});
