/**
 * Purpose: Sprint 33's fix round on the panel's side, without a network: a Squads proposal's summary and JSON read the
 *          same bytes (its instruction data, in base64 and by SHA-256, is the message's own instruction); a record's
 *          draft is signed only when it is what the form asked for; a voucher batch reloaded in the middle skips what
 *          landed; each page's slice carries only what it renders; and the site's limiter forgets old wallets. Fix round
 *          2: the limiter's cap, `onListAt`, a voucher seen in any status.
 * Version: 0.2.0 (fix round 2)
 * Sprint:  33 (the team panel for v5, its fix round)
 */
import { describe, expect, test } from "bun:test";
import {
  address,
  appendTransactionMessageInstruction,
  createNoopSigner,
  createTransactionMessage,
  decompileTransactionMessage,
  getBase64Decoder,
  getCompiledTransactionMessageDecoder,
  compileTransaction,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  type Blockhash,
} from "@solana/kit";
import { buildSetSwitches } from "@brot/sdk/tx";

import { pendingLines } from "../crumbs/pending";
import { describeProposal, sha256Hex } from "./chain-act";
import { draftMismatch } from "./draft-check";
import { onListAt } from "../kols/grant";
import { LEDGER_HIT_KEYS, ledgerHitKeys, takeLedgerSlot } from "./ledger-route";
import { bdsSlice, kolsSlice } from "./slices";

const ADMIN = address(`${"1".repeat(31)}A`);

describe("the fix round, panel side", () => {
  test("a proposal's summary and JSON describe the same bytes", async () => {
    const ix = await buildSetSwitches({
      admin: createNoopSigner(ADMIN),
      switches: { kindsEnabled: 3, featuresEnabled: 63 },
    });
    const message = pipe(
      createTransactionMessage({ version: 0 }),
      (m) => setTransactionMessageFeePayerSigner(createNoopSigner(ADMIN), m),
      (m) =>
        setTransactionMessageLifetimeUsingBlockhash(
          { blockhash: "11111111111111111111111111111111" as Blockhash, lastValidBlockHeight: 1n },
          m,
        ),
      (m) => appendTransactionMessageInstruction(ix, m),
    );
    const p = await describeProposal(ix, message, ADMIN);
    const signed = decompileTransactionMessage(
      getCompiledTransactionMessageDecoder().decode(compileTransaction(message).messageBytes),
    );
    const inMessage = signed.instructions[0]!;
    expect(p.instruction.program).toBe(inMessage.programAddress);
    expect(p.instruction.data_base64).toBe(getBase64Decoder().decode(inMessage.data!));
    expect(p.dataSha256).toBe(await sha256Hex(new Uint8Array(inMessage.data!)));
    expect(p.trusted).toBe(true);
    expect(p.lines.join("\n")).toContain(ADMIN);
  });

  test("a draft is signed only when it is the form's", () => {
    const text = (record: object) => `brot-ledger-record/2 levain 3 ${"0".repeat(64)}\n${JSON.stringify(record)}`;
    const ask = { domain: "levain" as const, kind: "kol.add", subject: "new", body: { wallet: "W" } };
    const good = { at: 1, body: { wallet: "W" }, domain: "levain", kind: "kol.add", subject: "kol-3" };
    expect(draftMismatch(text(good), ask)).toBeNull();
    expect(draftMismatch(text({ ...good, body: { wallet: "X" } }), ask)).toContain("body");
    expect(draftMismatch(text({ ...good, kind: "kol.remove" }), ask)).toContain("kind");
    expect(draftMismatch(text({ ...good, subject: "bd-1" }), ask)).toContain("subject");
    expect(draftMismatch(text(good).replace(" levain ", " bd "), ask)).toContain("registry");
  });

  test("a voucher batch reloaded mid-way skips what landed", async () => {
    const line = (baker: string, nonce: number, loaded: boolean | null) => ({
      index: nonce,
      baker,
      lamports: "1",
      nonce: String(nonce),
      loaded,
    });
    const lines = [line("A", 1, true), line("B", 2, false), line("C", 3, null)];
    const onChain = new Set(["B:2"]); // B landed after the indexer's last read
    const left = await pendingLines(lines, async (b, n) => onChain.has(`${b}:${n}`));
    expect(left.map((l) => l.baker)).toEqual(["C"]);
  });

  test("each page's slice carries only what it renders", () => {
    const ledger = {
      ...{
        role: "signer",
        now: 5,
        bds: [],
        sponsors: [],
        payouts: {},
        wallet_changes: [],
        outflows: {},
        crumbs_weeks: [],
      },
      kols: [{ id: "kol-1" }],
      statements: {
        state: "ok",
        bd_months: [],
        earned: { bd: [{ wallet: "W" }] },
        levain: { packages: [], progress: [] },
      },
    } as never;
    expect(Object.keys(kolsSlice(ledger, null)).sort()).toEqual(["credits", "kols", "levain", "now"]);
    expect(JSON.stringify(kolsSlice(ledger, null))).not.toContain('"W"');
    expect(bdsSlice(ledger).earned).toEqual([{ wallet: "W" }] as never);
  });

  test("the site's limiter forgets a wallet a minute after its last request, and keeps at most its cap", () => {
    expect(takeLedgerSlot("old-wallet", 3_000_000_000)).toBe(true);
    const before = ledgerHitKeys();
    takeLedgerSlot("new-wallet", 3_000_000_061);
    expect(ledgerHitKeys()).toBeLessThanOrEqual(before);
    const t = 4_000_000_000; // a minute past every earlier wallet: they are swept first
    for (let i = 0; i < LEDGER_HIT_KEYS; i += 1) takeLedgerSlot(`wallet-${i}`, t);
    expect(ledgerHitKeys()).toBe(LEDGER_HIT_KEYS);
    expect(takeLedgerSlot("one-too-many", t)).toBe(false);
  });

  test("a KOL is on the list from its effective time, until removed", () => {
    expect(onListAt({ added_at: 10, removed_at: null }, 9)).toBe(false);
    expect(onListAt({ added_at: 10, removed_at: null }, 10)).toBe(true);
    expect(onListAt({ added_at: 10, removed_at: 20 }, 30)).toBe(false);
  });

  test("a voucher seen loaded in any status is never pending, even with its account closed", async () => {
    const line = (baker: string, loaded: boolean | null) => ({ index: 0, baker, lamports: "1", nonce: "9", loaded });
    const left = await pendingLines([line("spent", true), line("fresh", false)], async () => false);
    expect(left.map((l) => l.baker)).toEqual(["fresh"]);
  });
});
