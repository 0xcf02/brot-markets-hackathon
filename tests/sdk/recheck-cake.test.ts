/**
 * Purpose: `recheck`'s kind 19 arm narrowed (packages/sdk/src/read/recheck-cake.ts; Sprint 48, lane qs's reviews): a
 *          void the Cake does not give counts as a signer's, `null`, only for a reason a signer can record (the
 *          program's `team_may_choose`, pinned, and `CreatorCancelled`); a reader's finding the Cake does not give
 *          (`UnreadableAccount`, `ExponentChanged`, a pool's own voids) is `consistent: false`, against a decided Cake,
 *          another void, an open Cake or none; the same reason recorded by the Cake agrees. The read half's list equals
 *          the transaction half's `TEAM_VOID_REASONS` and the creator's cancel. Needs the SBF build (the devnet one).
 *          Filter: `bun test tests/ -t "recheck's kind 19 arm"`.
 * Version: 0.1.0
 * Sprint:  48 (lane qw, third pass)
 */
import { beforeAll, describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";

import * as R from "@brot/sdk/read";
import { TEAM_VOID_REASONS } from "@brot/sdk/tx";

import { getCakeDecoder, getCakeEncoder, type Cake } from "../../packages/sdk/src/idl/generated/accounts";
import { recheckCake, SIGNER_VOID_REASONS } from "../../packages/sdk/src/read/recheck-cake";
import * as P from "../brot/program";
import { openCake } from "../brot/questions-cake-flow";
import { cakeWorld, Format, Source } from "../brot/questions-cake-kit";
import { now } from "../brot/setup";

let cake: Address;
let raw0: { owner: string; data: Uint8Array };
let cake0: Cake;

const asRaw = (patch: Partial<Cake>) => ({
  owner: raw0.owner,
  data: new Uint8Array(getCakeEncoder().encode({ ...cake0, ...patch })),
});
const voided = (voidReason: R.VoidReason) => ({
  outcome: R.Outcome.Void,
  voidReason,
  observedValue: 0n,
  publishTime: 0n,
});

beforeAll(async () => {
  const w = await cakeWorld();
  const deadlineAt = now(w.client) + 7n * P.DAY;
  const o = await openCake(w, {
    format: Format.Duel,
    subjects: [
      { source: Source.PythPrice, group: 0, feed: "SOL" },
      { source: Source.PythPrice, group: 1, feed: "ETH" },
    ],
    deadlineAt: deadlineAt - (deadlineAt % 300n),
  });
  if (!o.sent.ok) throw new Error("the opening failed");
  cake = o.cake;
  const a = w.client.svm.getAccount(cake);
  if (!a.exists) throw new Error("no Cake");
  raw0 = { owner: a.programAddress as string, data: new Uint8Array(a.data) };
  cake0 = getCakeDecoder().decode(raw0.data);
});

describe("recheck's kind 19 arm", () => {
  test("the signer's reasons: team_may_choose's four and the creator's cancel, as the transaction half lists them", () => {
    expect([...SIGNER_VOID_REASONS].sort()).toEqual([...TEAM_VOID_REASONS, R.VoidReason.CreatorCancelled].sort());
  });

  test("a void the Cake does not give is a signer's, null, only for a reason a signer can record", () => {
    const base = { kind: R.ReaderKind.CakeAnswer };
    const yes = asRaw({ state: R.CakeState.Resolved, winners: 1, infoAt: 7n });
    for (const reason of SIGNER_VOID_REASONS) {
      const r = recheckCake(voided(reason), base, cake, yes);
      expect([R.VoidReason[reason], r.consistent, r.matches]).toEqual([R.VoidReason[reason], null, null]);
      expect(r.note).toContain("by a signer, not by the Cake: the Cake gives its first answer");
      // Sprint 48's fix round (red team L6): with no Cake read, nothing was checked, and the note says so.
      const none = recheckCake(voided(reason), base, cake, null);
      expect([none.consistent, none.note.includes("by a signer")]).toEqual([null, false]);
      expect(none.note).toContain(`voided (${R.VoidReason[reason]}): not checked, no Cake reads here`);
    }
  });

  test("a reader's finding the Cake does not give is consistent: false; the same one recorded agrees", () => {
    const base = { kind: R.ReaderKind.CakeAnswer };
    const yes = asRaw({ state: R.CakeState.Resolved, winners: 1, infoAt: 7n });
    const stale = asRaw({ state: R.CakeState.Void, voidReason: R.VoidReason.StaleFeed, infoAt: 0n });
    const open = asRaw({ state: R.CakeState.Open });
    const findings = [R.VoidReason.UnreadableAccount, R.VoidReason.ExponentChanged, R.VoidReason.PoolTooQuiet];
    for (const reason of findings) {
      for (const [where, raw] of [
        ["a YES", yes],
        ["another void", stale],
        ["an open Cake", open],
        ["no Cake", null],
      ] as const) {
        const r = recheckCake(voided(reason), base, cake, raw);
        expect([R.VoidReason[reason], where, r.consistent]).toEqual([R.VoidReason[reason], where, false]);
        expect(r.note).toContain(`voided (${R.VoidReason[reason]}), a finding only the Cake records`);
      }
      expect(recheckCake(voided(reason), base, cake, yes).matches).toBe(false);
    }
    for (const reason of [R.VoidReason.UnreadableAccount, R.VoidReason.ExponentChanged]) {
      const same = asRaw({ state: R.CakeState.Void, voidReason: reason, infoAt: 0n });
      expect([R.VoidReason[reason], recheckCake(voided(reason), base, cake, same).consistent]).toEqual([
        R.VoidReason[reason],
        true,
      ]);
    }
  });
});
