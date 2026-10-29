/**
 * Purpose: the team panel's v5 facts (Sprint 33; src/admin/panel.ts) on a scripted chain, no cluster: a KOL's credits,
 *          an added prize with Brot's part held while its campaign is open, a house campaign listed, a voucher in
 *          totals and, once expired, by address and loader only (never its baker or lamports: a Crumbs redemption),
 *          the seeders' week; the answer matches its SDK schema; the private route serves it only with the token; and
 *          (the fix round) the swept total over every sweep, not only the 50 listed, in a test bounded by construction.
 * Version: 0.2.0 (the fix round: the swept total)
 * Sprint:  33 (the team panel for v5)
 */
import { describe, expect, test } from "bun:test";
import { getBase58Decoder } from "@solana/kit";
import { Origin } from "@brot/sdk/read";
import { AdminPanelSchema } from "@brot/sdk/schemas";

import { computeAdminPanel } from "../src/admin/panel";
import { ADMIN_PANEL_PATH, handleAdmin } from "../src/admin/routes";
import { openStore } from "../src/db/store";
import { createIngest } from "../src/ingest";
import { ADDR, noLive, scripted, SOL, txOf } from "./fake-chain";
import * as V from "./fake-chain-v5";

const AT = (c: string) => `${"1".repeat(31)}${c}`;
/** A signature of its own for the `i`-th transaction (the kit's SIG repeats per first letter). */
const uniqueSig = (i: number) =>
  getBase58Decoder().decode(new Uint8Array(64).map((_, k) => (k === 0 ? 0xee : k === 1 ? i + 1 : 3)));
const [C1, HOUSE, SPONSOR, SEEDER, BAKER, TEAM, OPENER, KOL, VOUCHER] = [
  ...[ADDR(2), ADDR(4), ADDR(5), ADDR(6), ADDR(7)],
  ...[AT("B"), AT("C"), AT("F"), AT("D")],
];

async function panelFile() {
  const store = openStore(":memory:");
  const txs = [
    txOf("a", 9, [V.rolesSet([TEAM], OPENER), V.creditsSet(KOL, TEAM, 10, 1)]),
    txOf("b", 10, [V.voucherLoaded(VOUCHER, BAKER, TEAM, SOL / 5n)]),
    txOf("c", 11, [V.openedV5(C1)]),
    txOf("d", 12, [V.prizeAdded(C1, 1n, SPONSOR, false, 4_250_000_000n, 750_000_000n, 1)]),
    txOf("e", 13, [V.join(C1, 2n, SEEDER, 1, 2n * SOL, [0n, 2n * SOL], { flags: V.JOIN_FLAGS.seeder })]),
    txOf("f", 14, [V.openedV5(HOUSE, { origin: Origin.House, creator: OPENER })]),
  ];
  await createIngest(scripted({ txs }).rpc, store, { readLive: noLive, pageSize: 100 }).refresh();
  return store;
}

describe("the panel's v5 facts", () => {
  test("credits, a held Brot part, a house campaign, vouchers in totals, a seeders' week", async () => {
    const store = await panelFile();
    const panel = AdminPanelSchema.parse(computeAdminPanel(store, 1_800_000_000));
    expect(panel.credits).toMatchObject([{ creator: KOL, loaf: 10, set_by: TEAM, closed: 0 }]);
    expect(panel.sponsor_prizes).toMatchObject([{ campaign: C1, sponsor: SPONSOR, brot_lamports: "750000000" }]);
    expect(panel.fees).toMatchObject({ sponsor_brot_added: "750000000", sponsor_brot_held: "750000000" });
    expect(panel.fees.sponsor_brot_kept).toBe("0");
    expect(panel.house.map((h) => h.address)).toEqual([HOUSE]);
    expect(panel.vouchers.loaded).toEqual({ count: 1, lamports: (SOL / 5n).toString() });
    expect(panel.vouchers.expired).toEqual([]);
    expect(panel.seeders.reduce((n, w) => n + w.joins, 0)).toBe(1);
  });

  // Bounded by construction (the fix round's incident): a fixed count of sweeps, each with its own signature (the
  // kit's SIG takes only a name's first letter, and 60 equal signatures made the listing page forever), a page of 100,
  // and a hard timeout.
  const SWEEPS = 60;
  test("the swept total counts every sweep, beyond the 50 listed", async () => {
    const store = openStore(":memory:");
    const sweep = (i: number) => ({
      name: "FeesSwept",
      data: { signer: TEAM, feeRecipient: OPENER, amount: BigInt(i + 1) },
    });
    const txs = Array.from({ length: SWEEPS }, (_, i) => {
      const tx = txOf("s", 20 + i, [sweep(i)]);
      return { ...tx, transaction: { ...tx.transaction, signatures: [uniqueSig(i)] } } as typeof tx;
    });
    await createIngest(scripted({ txs }).rpc, store, { readLive: noLive, pageSize: 100 }).refresh();
    const { fees } = computeAdminPanel(store, 1_800_000_000);
    expect(fees.sweeps).toHaveLength(50);
    expect(fees.swept).toBe(String((SWEEPS * (SWEEPS + 1)) / 2));
  }, 10_000);

  test("an expired voucher by address and loader only", async () => {
    const store = await panelFile();
    const { expired } = computeAdminPanel(store, 1_900_000_000).vouchers;
    expect(expired).toEqual([{ voucher: VOUCHER, loaded_by: TEAM, expires_at: 1_805_184_000 }]);
    expect(JSON.stringify(expired)).not.toContain(BAKER);
  });

  test("the private route serves it only with the token", async () => {
    const store = await panelFile();
    const ask = (auth?: string) =>
      handleAdmin(
        store,
        new Request(`http://127.0.0.1${ADMIN_PANEL_PATH}`, { headers: auth ? { authorization: auth } : {} }),
        "t".repeat(40),
        () => 1_800_000_000,
      );
    expect(ask().status).toBe(401);
    const answer = ask(`Bearer ${"t".repeat(40)}`);
    expect(answer.status).toBe(200);
    expect(AdminPanelSchema.safeParse(await answer.json()).success).toBe(true);
  });
});
