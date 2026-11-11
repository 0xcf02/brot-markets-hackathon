/**
 * Purpose: the team panel's overview of the payout ledgers (Sprint 33; panel/overview.ts, panel/routes.ts), no cluster:
 *          a vouchers batch is shown by its lines' count, totals and funding, its public report in totals only (never a
 *          baker), and its lines (each baker, amount and nonce) reach only the voucher authority's signed request; a BD
 *          payout wallet changed after the BD program's last batch is flagged for its next signer, an earlier one is not.
 * Version: 0.1.0
 * Sprint:  33 (the team panel for v5)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner, getBase58Decoder, signBytes, type KeyPairSigner } from "@solana/kit";

import { appendBdRecord } from "../src/bd/registry";
import { BD, LEVAIN, payoutDomain, SPONSORS } from "../src/domains";
import { panelOverview } from "../src/panel/overview";
import { createPanelRoutes, PANEL_PREFIX } from "../src/panel/routes";
import { REGISTRY_DELAY } from "../src/record-rows";
import { openDomain, type Store } from "../src/store";
import { FEB, teamKey } from "./statement-kit";

const b58 = getBase58Decoder();
const AT = (c: string) => `${"1".repeat(31)}${c}`;
const [BAKER, PAYER] = [AT("K"), AT("P")];

function batch(ledger: Store, n: number, at: number, lines: [string, string, string][]) {
  ledger.db.run(
    `INSERT INTO batches (batch, payer, statement, as_of_slot, rent_min, total, prepared_at, lines_digest, plan_sha256,
       not_after, prepare_slot, multisig, usdc_mint, usdc_total) VALUES (?, ?, 's', '1', '0', ?, ?, 'd', 'h', 0, '1', ?, NULL, '0')`,
    [n, PAYER, lines.reduce((s, l) => s + BigInt(l[1]), 0n).toString(), at, AT("M")],
  );
  lines.forEach(([wallet, amount, status], idx) =>
    ledger.db.run(
      "INSERT INTO payouts (batch, idx, wallet, amount, asset, status, nonce) VALUES (?, ?, ?, ?, 'sol', ?, '1')",
      [n, idx, wallet, amount, status],
    ),
  );
}

const files = () => ({
  bd: openDomain(":memory:", BD),
  sponsors: openDomain(":memory:", SPONSORS),
  levain: openDomain(":memory:", LEVAIN),
});

describe("the payout ledgers in the panel's overview", () => {
  test("a vouchers batch in totals, its lines only for the voucher authority", async () => {
    const vouchers = openDomain(":memory:", payoutDomain("vouchers"));
    batch(vouchers, 1, FEB, [[BAKER, "13333333", "prepared"]]);
    const f = files();
    const view = panelOverview({ files: f, payouts: { vouchers }, crumbs: null, now: FEB + 60 });
    const b = view.payouts.vouchers![0]!;
    expect(b).toMatchObject({ batch: 1, total: "13333333", lines: { prepared: 1, landed: 0 } });
    expect(b.report).toBeDefined();
    expect(JSON.stringify(view)).not.toContain(BAKER);
    const authority: KeyPairSigner = await generateKeyPairSigner();
    const routes = createPanelRoutes({
      ...{ token: "t".repeat(40), files: f, payouts: { vouchers }, crumbs: null, statements: null },
      ...{ signers: [], voucherAuthority: authority.address, now: () => FEB + 60 },
    });
    const call = (path: string, body: unknown) =>
      routes(
        new Request(`http://127.0.0.1${PANEL_PREFIX}${path}`, {
          method: "POST",
          headers: { authorization: `Bearer ${"t".repeat(40)}` },
          body: JSON.stringify(body),
        }),
        new URL(`http://127.0.0.1${PANEL_PREFIX}${path}`),
      );
    const ask = {
      purpose: "vouchers.read",
      wallet: authority.address,
      domain: "vouchers",
      subject: "open",
      payload: {},
    };
    const { message } = (await (await call("requests", ask)).json()) as { message: string };
    const signature = b58.decode(await signBytes(authority.keyPair.privateKey, new TextEncoder().encode(message)));
    expect(await (await call("vouchers/batch", { message, signature })).json()).toEqual({
      batch: 1,
      lines: [{ index: 0, baker: BAKER, lamports: "13333333", nonce: "1", loaded: null }],
    });
  });

  test("a BD payout wallet changed after the last BD batch is flagged; one before it is not", async () => {
    const f = files();
    const team = await teamKey();
    const put = async (kind: string, body: unknown, at: number) =>
      appendBdRecord(f.bd, await team.sign(f.bd, "bd", kind, "bd-1", body, at), team.options(at));
    await put("bd.register", { payout_wallet: AT("A"), referred_by: null }, FEB);
    await put("bd.wallet", { payout_wallet: AT("B") }, FEB + 10);
    const bdLedger = openDomain(":memory:", payoutDomain("bd"));
    batch(bdLedger, 1, FEB + 10 + REGISTRY_DELAY + 5, [[AT("B"), "1000", "landed"]]);
    await put("bd.wallet", { payout_wallet: AT("C") }, FEB + 20);
    const view = panelOverview({ files: f, payouts: { bd: bdLedger }, crumbs: null, now: FEB + 100 });
    // Each change counts from REGISTRY_DELAY after the ledger recorded it: B before the batch, C after it.
    expect(view.wallet_changes.map((c) => c.wallet)).toEqual([AT("C")]);
    expect(view.outflows.bd).toEqual({ landed_sol: "1000", landed_usdc: "0", batches: 1 });
  });
});
