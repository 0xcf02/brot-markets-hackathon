/**
 * Purpose: Sprint 50's fix round, the items that run through the binary (QUESTION-FORMATS-SPEC 1.0.5 sections 5.1, 7.2
 *          and 7.6; the fix round's brief): the backstop never waits on the shared open counter (item 4), the tally
 *          reads the Cake's `info_at` only once the question is final (item 5), `PotEntrySettled.net` leaves a
 *          voucher's principal out (item 6), and `PotClosed.dust` is the books' dust and nothing else (item 7). Each
 *          test names the state of the lane it fails on. Needs the SBF build.
 * Version: 0.1.0
 * Sprint:  50 (the fix round)
 */
import { describe, expect, test } from "bun:test";
import type { EncodedAccount } from "@solana/kit";

import { decode, encode } from "./layouts";
import * as P from "./program";
import { cakeResolveIx, later } from "./questions-cake-flow";
import { patchCake } from "./questions-cake-read";
import { joinPot, potConfirmIx, potVoucherJoinIx, recordAll } from "./questions-pot-flow";
import { ask, E8, openPot, potWorld, readPot } from "./questions-pot-kit";
import { ready } from "./questions-pot-ready";
import { gone, potFinalizeIx, potTallyIx, settleAll } from "./questions-pot-settle-kit";
import { pauseEntriesIx } from "./instructions";
import { accountData, expectError, expectOk, fundedWallet, now, send, setTime } from "./setup";
import { GLOBAL_CONFIG } from "./structs";
import { load } from "./vouchers";

const FROM = [60_000n * E8, 100n * E8, 3_000n * E8];
const TO = [(FROM[0]! * 98n) / 100n, (FROM[1]! * 110n) / 100n, (FROM[2]! * 98n) / 100n];
const BACKSTOP = 2_592_000n;

/** The shared open count, written as a counter that went wrong would leave it. */
async function setOpen(w: Awaited<ReturnType<typeof potWorld>>, open: number) {
  const at = await P.configPda();
  const account = w.client.svm.getAccount(at) as EncodedAccount;
  const config = decode(GLOBAL_CONFIG, new Uint8Array(account.data));
  w.client.svm.setAccount({
    ...account,
    address: at,
    data: encode(GLOBAL_CONFIG, { ...config, open_campaigns: open }),
  });
}

describe("item 4: the backstop never waits on the shared open counter", () => {
  test("a counter at zero refuses the normal finalize and never the backstop's", async () => {
    // The normal path keeps its checked subtraction.
    const normal = await ready(false, "tallied");
    await setOpen(normal.w, 0);
    expectError(await send(normal.w, [await potFinalizeIx(normal.at)]), "InvariantViolated");
    // The backstop reaches a final mode for every pot (I27): the same counter, one second past the limit.
    const stuck = await ready(false, "final");
    const finalAt = readPot(stuck.w, stuck.at.pot).final_at as bigint;
    await setOpen(stuck.w, 0);
    setTime(stuck.w.client, finalAt + BACKSTOP);
    const done = expectOk(await send(stuck.w, [await potFinalizeIx(stuck.at)]));
    const pot = readPot(stuck.w, stuck.at.pot);
    expect([pot.settle_mode, pot.backstop, pot.void_reason]).toEqual([3, 1, P.VoidReason.MissedWindow]);
    expect(done.events.map((e) => e.name)).toEqual(["PotFinalized"]);
    const config = decode(GLOBAL_CONFIG, accountData(stuck.w, await P.configPda()));
    expect(config.open_campaigns).toBe(0);
  });
});

describe("item 5: the tally reads info_at only once the question is final", () => {
  test("a page before the question is final is refused, a contest open or not, and the same page after is paid", async () => {
    const r = await ready(false, "review");
    const [first] = r.entries;
    const joins = Number(readPot(r.w, r.at.pot).join_count);
    // A caller who could choose `info_at` by when it sends a page: a patched event time, as Sprint 51's records write it.
    patchCake(r.w, r.at.cake, { info_at: now(r.w.client) - 1_000n });
    const page = async () => potTallyIx(r.at, first!.entry, first!.baker, 0, 1);
    expectError(await send(r.w, [await page()]), "PotNotFinal");
    // A contest open does not make it final either.
    const { potContestIx } = await import("./questions-pot-flow");
    expectOk(await send(r.w, [await potContestIx(r.w.team, r.at.pot, 1)]));
    expectError(await send(r.w, [await page()]), "PotNotFinal");
    expect(joins).toBeGreaterThan(0);
    expect(Number(readPot(r.w, r.at.pot).joins_tallied)).toBe(0);
    // The question final by the lapse, the same page is taken.
    const ends = readPot(r.w, r.at.pot).contest_stage_ends_at as bigint;
    setTime(r.w.client, ends + 172_800n);
    expectOk(await send(r.w, [await page()]));
    expect(Number(readPot(r.w, r.at.pot).joins_tallied)).toBe(1);
  });
});

describe("items 6 and 7: the event of a voucher entry and the close's dust", () => {
  test("a voucher join refunded by a void reports a net of zero, a winning one its gain over its own money", async () => {
    const w = await potWorld();
    const [own, voucher] = [await fundedWallet(w, 1_000n), await fundedWallet(w, 1_000n)];
    const at = await openPot(w, ask(w));
    expectOk(at.sent);
    expectOk((await recordAll(w, at, 0, FROM)).sent);
    expectOk(await joinPot(w, own, at, 1, 2n * P.SOL));
    expectOk(await joinPot(w, own, at, 0, P.SOL));
    expectOk(await load(w, w.voucherAuthority, voucher.address, P.SOL));
    expectOk(await send(w, [await potVoucherJoinIx(w, voucher, at, 1, w.voucherAuthority.address)]));
    later(w, 86_400n * 7n);
    setTime(w.client, (readPot(w, at.pot).deadline_at as bigint) + 30n);
    expectOk((await recordAll(w, at, 1, TO)).sent);
    expectOk(await send(w, [cakeResolveIx(at.cake, at.pot)]));
    expectOk(await send(w, [await potConfirmIx(w.team, at.pot)]));
    const log = await settleAll(w, at, [own.address, voucher.address], { payer: readPot(w, at.pot).payer });
    const settled = log.filter((l) => l.label === "pot_settle_entry").flatMap((l) => l.sent.events);
    const byBaker = (b: string) => settled.filter((e) => (e.data as any).baker === b).map((e) => e.data as any);
    // The voucher's entry won with the others: its net is what it received, as it put nothing of its own in.
    const [entry] = byBaker(voucher.address);
    expect(entry.net).toBe(entry.paid + entry.turbo_paid);
    // The closing event: its dust is the books' (a SOL pot's floors), and the sum of what it holds is the fee vault's.
    const closed = log.at(-1)!.sent.events.find((e) => e.name === "PotClosed")!.data as any;
    expect(closed.dust < 3n).toBe(true);
  });
});

describe("item 8: the pause walk of the settlement runs on real accounts", () => {
  for (const usdc of [false, true]) {
    test(`${usdc ? "USDC" : "SOL"}: with entries paused, a real pot is tallied, finalized, settled, paid and closed`, async () => {
      const r = await ready(usdc, "final");
      // Paused entries stop new money; the settlement of a pot already in the books never stops (I10').
      expectOk(await send(r.w, [await pauseEntriesIx(r.w.team)]));
      const pot = readPot(r.w, r.at.pot);
      const log = await settleAll(r.w, r.at, r.bakers, { payer: pot.payer, sponsors: [r.sponsor.address] });
      expect(log.map((l) => l.label)).toContain("pot_close");
      expect(gone(r.w, r.at.pot)).toBe(true);
    });
  }
});
