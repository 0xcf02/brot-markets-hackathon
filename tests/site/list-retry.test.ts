/**
 * Purpose: the site's two lists survive a refusal (Sprint 36 fix lane s36f2; the Phase 4 re-run, switches on, where the
 *          relay's list bucket refused one `getProgramAccounts` and "Pay with a voucher" never appeared): a refused or
 *          failed list is asked again after short bounded waits (`app/features/campaign-page/list-retry.ts`), through
 *          the relay's own bucket with the site's own code; it stops after its last wait and on an abort; the page sees
 *          only the read of the key it asks for, and a failure, never the list it held before (use-list.ts); and the
 *          box that failed says so with "Try again" (list-failed.tsx). Filter: `bun test tests/site -t "list retry"`.
 * Version: 0.1.0
 * Sprint:  36 (pre-beta verification), fix lane s36f2
 *
 * The component is imported by a computed path, so the tests' typecheck does not follow it into the site's TSX.
 */
import { afterEach, describe, expect, test } from "bun:test";
import {
  generateKeyPairSigner,
  getBase64Decoder,
  isSolanaError,
  SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR,
  type Address,
} from "@solana/kit";
import { ACCOUNT_TAG, Currency, LAYOUT_VERSION, PROGRAM_ID } from "@brot/sdk/read";

import { getVoucherEncoder } from "../../packages/sdk/src/idl/generated/accounts/voucher";
import { LISTS } from "../../app/features/campaign-page/copy-v5";
import { LIST_WAITS_MS, withRetries } from "../../app/features/campaign-page/list-retry";
import { listFor, readyList, type HeldList } from "../../app/features/campaign-page/use-list";
import { listSponsors, listVouchersOf } from "../../app/features/campaign-page/v5-reads";
import { LIST_PER_CLIENT } from "../../services/rpc/src/list-gate";
import { setup, siteRpc } from "../../services/rpc/tests/kit";

const BAKER = "Fg6PaFpoGXkYsidMpWTK6W2BeZ7FEfcYkg476zPFsLnS" as Address;
const VOUCHER_AT = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin" as Address;

let restore: (() => void) | null = null;
afterEach(() => restore?.());

const voucherBytes = () =>
  new Uint8Array(
    getVoucherEncoder().encode({
      tag: ACCOUNT_TAG.voucher,
      version: LAYOUT_VERSION.voucher,
      bump: 254,
      baker: BAKER,
      lamports: 500_000_000n,
      expiresAt: 1_900_000_000n,
      loadedBy: VOUCHER_AT,
      nonce: 1n,
      currency: Currency.Sol,
      reserved: new Uint8Array(4),
    }),
  );
const listed = (data: Uint8Array) => ({
  pubkey: VOUCHER_AT,
  account: {
    owner: PROGRAM_ID,
    lamports: 2_000_000,
    executable: false,
    rentEpoch: 0,
    space: data.length,
    data: [getBase64Decoder().decode(data), "base64"],
  },
});

/** The site's kit client into a relay whose list bucket is spent: every list before this one named another campaign. */
async function spentRelay() {
  const isVoucherList = (params: unknown[]) =>
    (params[1] as { filters: [{ dataSize: number }] }).filters[0].dataSize === voucherBytes().length;
  const relay = setup({ answer: (call) => ({ result: isVoucherList(call.params) ? [listed(voucherBytes())] : [] }) });
  const site = siteRpc(relay.relay);
  restore = site.restore;
  for (let i = 0; i < LIST_PER_CLIENT.burst; i++)
    await listSponsors(site.rpc, (await generateKeyPairSigner()).address, { waits: [] });
  return { relay, rpc: site.rpc };
}

describe("list retry", () => {
  test("a refused voucher list is asked again through the relay's bucket and arrives (the Phase 4 re-run)", async () => {
    const { relay, rpc } = await spentRelay();
    const before = relay.calls.length;
    const waited: number[] = [];
    // The relay's clock moves by each wait, as the browser's would; the bucket earns its token back meanwhile.
    const sleep = async (ms: number) => {
      waited.push(ms);
      relay.clock.now += ms;
    };
    const vouchers = await listVouchersOf(rpc, BAKER, { sleep });
    expect(vouchers.map((v) => [v.address, v.voucher.lamports])).toEqual([[VOUCHER_AT, 500_000_000n]]);
    expect(waited.length).toBeGreaterThan(0);
    expect(waited).toEqual(LIST_WAITS_MS.slice(0, waited.length));
    expect(relay.calls.length).toBe(before + 1);
  });

  test("without its waits the same list fails, refused by the relay's rate (429)", async () => {
    const { rpc } = await spentRelay();
    const error = await listVouchersOf(rpc, BAKER, { waits: [] }).catch((e: unknown) => e);
    expect(isSolanaError(error, SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR) && error.context.statusCode).toBe(429);
  });

  test("the tries are bounded: four over about five seconds, then the last failure", async () => {
    let calls = 0;
    const waited: number[] = [];
    const failing = async () => {
      calls++;
      throw new Error(`refused ${calls}`);
    };
    await expect(withRetries(failing, { sleep: async (ms) => void waited.push(ms) })).rejects.toThrow("refused 4");
    expect(calls).toBe(LIST_WAITS_MS.length + 1);
    expect(waited).toEqual([...LIST_WAITS_MS]);
    expect(waited.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(6_000);
    let n = 0;
    expect(
      await withRetries(async () => (++n < 3 ? Promise.reject(new Error("429")) : ["ok"]), { sleep: async () => {} }),
    ).toEqual(["ok"]);
  });

  test("an abort stops the waits at once: a read the page no longer wants asks nothing more", async () => {
    const stop = new AbortController();
    let calls = 0;
    const read = withRetries(
      async () => {
        calls++;
        throw new Error("refused");
      },
      { signal: stop.signal, waits: [60_000, 60_000] },
    );
    stop.abort(new Error("left"));
    await expect(read).rejects.toThrow();
    expect(calls).toBe(1);
  });

  test("the page sees only its key's read, and a failure replaces the list it held", () => {
    const held: HeldList<string> = { key: "wallet-a", state: { status: "ready", list: ["voucher-a"] } };
    expect(listFor(held, "wallet-a")).toEqual({ status: "ready", list: ["voucher-a"] });
    expect(listFor(held, "wallet-b")).toEqual({ status: "loading" });
    expect(readyList(listFor(held, "wallet-b"))).toBeNull();
    expect(listFor(held, null)).toBeNull();
    const failed: HeldList<string> = { key: "wallet-a", state: { status: "failed" } };
    expect(readyList(listFor(failed, "wallet-a"))).toBeNull();
    expect(listFor(null, "wallet-a")).toEqual({ status: "loading" });
  });

  test("a box whose list failed says so and offers to try again", async () => {
    const site = (path: string) => `${import.meta.dir}/../../app/${path}`;
    const react = await import(site("node_modules/react/index.js"));
    const server = await import(site("node_modules/react-dom/server.node.js"));
    const { ListFailed } = await import(site("features/campaign-page/list-failed.tsx"));
    const html: string = server.renderToStaticMarkup(
      react.createElement(ListFailed, { text: LISTS.vouchersFailed, onRetry: () => {}, testId: "vouchers-failed" }),
    );
    expect(html).toContain('data-testid="vouchers-failed"');
    expect(html).toContain('role="alert"');
    expect(html).toContain(LISTS.vouchersFailed);
    expect(html).toContain(`>${LISTS.retry}</button>`);
  });
});
