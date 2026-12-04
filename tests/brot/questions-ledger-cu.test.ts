/**
 * Purpose: R3's compute budget (QUESTION-FORMATS-SPEC 1.0.8 section 13; Sprint 55): `admin_set_ledger` (79), `cake_create` of the four
 *          questions, `cake_record`'s Clock record, `ledger_post` (62) and `cake_resolve` of an R3 Cake against the 150,000 CU line. The least
 *          and the greatest of `RUNS` runs (a bump try costs 1,500 CU, so one run is noise), printed. Needs the SBF build.
 *          Filter: `bun test tests/ -t "R3 budget"`.
 * Version: 0.1.0
 * Sprint:  55 (R3, Brot's count of the ledger)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner } from "@solana/kit";

import { cakeCreateIx } from "./questions-cake-kit";
import { newId } from "./flows";
import { cakeRecordIx, cakeResolveIx, later } from "./questions-cake-flow";
import { addresses } from "./questions-counters-kit";
import { adminSetLedgerIx, ask, ledgerPostIx, ledgerWorld, openLedger, postOf } from "./questions-ledger-kit";
import * as P from "./program";
import { cakeWorld } from "./questions-cake-kit";
import { expectOk, now, send } from "./setup";

const RUNS = 12;
const LINE = 150_000;
const cu = (sent: ReturnType<typeof expectOk>) => Number(sent.computeUnits);

describe("R3 budget", () => {
  test(`79, the openings, the Clock record, 62 and the resolution: the least and the greatest of ${RUNS} runs, each under ${LINE} CU`, async () => {
    const rows: Record<string, number[]> = {};
    const note = (name: string, v: number) => (rows[name] ??= []).push(v);
    for (let i = 0; i < RUNS; i++) {
      const w0 = await cakeWorld({ public: false });
      const poster0 = await generateKeyPairSigner();
      note(
        "admin_set_ledger (first call)",
        cu(expectOk(await send(w0, [await adminSetLedgerIx(w0.admin, poster0.address)]))),
      );
      note(
        "admin_set_ledger (again)",
        cu(expectOk(await send(w0, [await adminSetLedgerIx(w0.admin, poster0.address)]))),
      );
      for (const q of [107, 108, 112, 121] as const) {
        const { w, poster } = await ledgerWorld();
        const a = ask(q, w, await addresses(2));
        const campaign = await P.campaignPda(newId());
        const created = expectOk(
          await send(w, [await cakeCreateIx(w.opener, campaign, { ...a, tail: [await P.ledgerRulesPda()] })]),
        );
        note(`cake_create ${q}`, cu(created));
        const o = await openLedger(w, a);
        expectOk(o.sent);
        later(w, a.deadlineAt + 10n - now(w.client));
        const mask = (1 << a.subjects.length) - 1;
        note(`cake_record clock ${q}`, cu(expectOk(await send(w, [cakeRecordIx(o.cake, o.campaign, 1, mask, [])]))));
        const total: [bigint, bigint] = q === 107 ? [100n, 1n] : [q === 108 ? 5n : 100n, 0n];
        const posted = expectOk(
          await send(w, [await ledgerPostIx(poster, o.cake, o.campaign, postOf(w, o.cake, total))]),
        );
        note(`ledger_post ${q}`, cu(posted));
        note(`cake_resolve ${q}`, cu(expectOk(await send(w, [cakeResolveIx(o.cake, o.campaign)]))));
      }
    }
    for (const [name, v] of Object.entries(rows)) {
      console.log(`${name}: least ${Math.min(...v)}, greatest ${Math.max(...v)} of ${v.length}; line ${LINE}`);
      expect(Math.max(...v)).toBeLessThan(LINE);
    }
  }, 180_000);
});
