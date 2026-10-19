/**
 * Purpose: the hand-built file the admin panel's indexer tests share (admin.test.ts, admin-route.test.ts): four
 *          openings with known money. A, a team key's price campaign, two-sided, paid out and closed; B, another
 *          wallet's open supply campaign entered an hour and three days ago; C, a graduation campaign finalized and
 *          paying out; D, a team key's empty campaign opened an hour ago; and a sweep of the fee vault. Each call
 *          writes a new file in a temporary folder, removed by `close`.
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { CampaignRow } from "../src/campaign-row";
import { openStore, type Store } from "../src/db/store";
import { addCampaign, addEntry, AT, DAY, LAMPORTS, SIGN, T0 } from "./rows";

export const SOL = LAMPORTS;
/** The indexer's clock in these tests. */
export const NOW = T0 + 30 * DAY;
export const W = (n: number) => AT(`W${n}`);
export const TEAM = AT("T");
/** `n` SOL as a lamport string, to the milli-SOL. */
export const sol = (n: number) => String(BigInt(Math.round(n * 1_000)) * (SOL / 1_000n));

export function adminFile(): { store: Store; close: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "brot-indexer-admin-"));
  const store = openStore(join(dir, "index.sqlite"));
  let seqs = 0;

  function settle(c: CampaignRow, recipient: string, role: "baker" | "creator" | "opener", paid: bigint) {
    seqs += 1;
    store.db.run(
      `INSERT INTO settlements (signature, ix_index, inner_index, campaign, opening, seq, recipient, role, paid, mode, slot,
         block_time) VALUES (?, 0, 0, ?, ?, ?, ?, ?, ?, NULL, 950, ?)`,
      [SIGN(`settle${seqs}`), c.address, c.opening, 500 + seqs, recipient, role, paid.toString(), NOW],
    );
  }
  function event(c: CampaignRow | null, name: string, data: Record<string, string>) {
    seqs += 1;
    store.db.run(
      `INSERT INTO events (signature, ix_index, inner_index, slot, ord, block_time, name, campaign, opening, seq, data, raw)
       VALUES (?, 0, 0, 960, ?, ?, ?, ?, ?, ?, ?, 'x')`,
      [
        SIGN(`event${seqs}`),
        960 + seqs,
        NOW,
        name,
        c?.address ?? null,
        c?.opening ?? null,
        c ? 600 + seqs : null,
        JSON.stringify(data),
      ],
    );
  }

  // A: a team key's price campaign, two-sided, paid out and closed: out of the reserve, in every total.
  const free = { creator: TEAM, creator_is_team: 1, opening_paid_lamports: "0", prize_lamports: "0" };
  const A = addCampaign(store, { address: AT(2), id: "10", ...free, opening_fee_lamports: "0", outcome: "No" });
  addEntry(store, A, W(1), "Yes", SOL);
  addEntry(store, A, W(2), "No", 2n * SOL);
  store.db.run("UPDATE campaigns SET status = 'Settled', settle_mode = 'Split', closed = 1 WHERE address = ?", [AT(2)]);
  settle(A, W(2), "baker", 2_700_000_000n);
  settle(A, TEAM, "creator", 30_000_000n);
  event(A, "FeeCollected", { amount: "270000000", openingFeeKept: "0" });
  // B: another wallet's supply campaign, open, two-sided, entered an hour and three days ago: all of it live.
  const B = addCampaign(store, { address: AT(3), id: "11", kind: "SupplyAtMost", opens_at: NOW - 5 * DAY });
  addEntry(store, B, W(1), "Yes", 3n * SOL, { block_time: NOW - 3_600 });
  addEntry(store, B, W(3), "No", SOL, { block_time: NOW - 3 * DAY });
  // C: a graduation campaign, finalized and paying out: 5 + 4.5 + 0.5 in, 4 + 0.05 paid and 1 moved to the fee vault.
  const C = addCampaign(store, {
    address: AT(4),
    id: "12",
    kind: "DbcGraduated",
    creator: AT("D"),
    opens_at: NOW - 6 * DAY,
  });
  addEntry(store, C, W(4), "Yes", 5n * SOL, { block_time: NOW - 2 * DAY });
  store.db.run(
    "UPDATE campaigns SET status = 'Settling', outcome = 'Yes', settle_mode = 'OneSided' WHERE address = ?",
    [AT(4)],
  );
  settle(C, W(4), "baker", 4n * SOL);
  settle(C, AT("D"), "creator", 50_000_000n);
  event(C, "FeeCollected", { amount: "1000000000", openingFeeKept: "500000000" });
  // D: a team key's empty campaign, opened an hour ago. Then a sweep of the fee vault, which names no campaign.
  addCampaign(store, { address: AT(5), id: "13", ...free, opening_fee_lamports: "0", opens_at: NOW - 3_600 });
  event(null, "FeesSwept", { signer: TEAM, feeRecipient: TEAM, amount: "200000000" });
  return { store, close: () => (store.close(), rmSync(dir, { recursive: true, force: true })) };
}
