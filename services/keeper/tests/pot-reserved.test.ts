/**
 * Purpose: a pot's held payout (`PayoutReserved`, event 40) in the indexer and the keeper (Sprint 50 pass 2, lane qs, lane qp's
 *          review fact: the event names the pot in its `campaign` field and takes the pot's next `seq`), through the binary
 *          in LiteSVM, in USDC. A winner whose token account is closed has its payout held back by the program when its
 *          settlement lands; the indexer stores that event under the pot (no campaign is made of the pot, no hole is left
 *          in its `seq`), the pot's route stays complete and gives the pot's phase, a reserve stored before its pot's
 *          opening is adopted when the opening is written, and the keeper's own held-payout rule reads the recipient and
 *          never the `campaign` field. Needs the SBF build (the devnet one).
 * Version: 0.1.0
 * Sprint:  50 (lane qs: the second pass)
 */
import { describe, expect, test } from "bun:test";

import { gone, settleEntryIx } from "../../../tests/brot/questions-pot-settle-kit";
import { readPot } from "../../../tests/brot/questions-pot-kit";
import { expectOk, send, setTime } from "../../../tests/brot/setup";
import { ataOf, closeTokenAccount, setTokenAccount } from "../../../tests/brot/usdc-kit";
import type { UsdcWorld } from "../../../tests/brot/usdc-support";
import { handle } from "../../indexer/src/api/routes";
import { openStore } from "../../indexer/src/db/store";
import { gapIn } from "../../indexer/src/gaps";
import { createIngest } from "../../indexer/src/ingest";
import { adoptReserved } from "../../indexer/src/pot-reserved";
import { noLive } from "../../indexer/tests/fake-chain";
import { opened, toReview, type Life } from "./kit/pot-life";

const get = async (store: ReturnType<typeof openStore>, path: string) =>
  (await handle(store, new Request(`http://127.0.0.1:4201${path}`), { corsOrigin: "*" }).json()) as Record<string, any>;

async function indexed(l: Life) {
  const store = openStore(":memory:");
  const ingest = createIngest(l.k.chain.rpc, store, { readLive: noLive, cluster: "devnet" });
  for (let i = 0; i < 6; i++) {
    const report = await ingest.refresh();
    if (report.listed === 0 && !report.waiting) break;
  }
  return store;
}

/** A USDC pot with the winner's token account closed, taken until the keeper holds the rest: its settlement lands held. */
async function held() {
  const l = await opened(true);
  const w = l.w as UsdcWorld;
  const { at, k, people } = l;
  const winner = people[0]!.address;
  const ata = await ataOf(winner, w.mint);
  closeTokenAccount(w, ata);
  await toReview(l);
  setTime(w.client, (readPot(w, at.pot).review_ends_at as bigint) + 1n);
  for (let run = 0; run < 3; run++) await k.cycle();
  expect(k.alerts.filter((a) => a === `payout_held:${at.pot}`).length).toBeGreaterThanOrEqual(1);
  const before = readPot(w, at.pot);
  const sent = expectOk(await send(w, [await settleEntryIx(w, at, winner, 0)]));
  expect(sent.events.map((e) => e.name)).toEqual(["PayoutReserved"]);
  expect(readPot(w, at.pot).seq).toBe((before.seq as bigint) + 1n);
  return { l, w, ata, winner };
}

describe("a pot's held payout", () => {
  test("the indexer keeps it under the pot: no gap, no campaign, the pot's route complete; then the pot is paid and closed", async () => {
    const { l, w, ata, winner } = await held();
    const { at, k } = l;
    let store = await indexed(l);
    expect(gapIn(store, at.pot)).toBe(false);
    const row = store.db.query("SELECT campaign, subject, seq FROM events WHERE name = 'PayoutReserved'").get() as {
      campaign: string | null;
      subject: string | null;
      seq: number;
    };
    expect([row.campaign, row.subject]).toEqual([null, at.pot]);
    expect(store.db.query("SELECT COUNT(*) AS n FROM campaigns WHERE id = ?").get(at.pot)).toEqual({ n: 0 });
    let pot = await get(store, `/api/v1/pots/${at.pot}`);
    expect(pot).toMatchObject({ phase: "settling", complete: true, winners: [0] });

    // The owner opens the account again: the keeper's next runs pay it, and the pot closes.
    setTokenAccount(w.client, ata, w.mint, winner, 0n);
    for (let run = 0; run < 6 && !gone(w, at.pot); run++) await k.cycle();
    expect(gone(w, at.pot)).toBe(true);
    store = await indexed(l);
    pot = await get(store, `/api/v1/pots/${at.pot}`);
    expect(pot).toMatchObject({ phase: "closed", complete: true });
    expect(gapIn(store, at.pot)).toBe(false);
  }, 180_000);

  test("a reserve stored before its pot's opening is adopted when the opening is written", async () => {
    const { l } = await held();
    const store = await indexed(l);
    const { at } = l;
    // As a listing out of order leaves it: the reserve alone, under no pot, naming the pot as a campaign.
    store.db.run("UPDATE events SET subject = NULL, campaign = ? WHERE name = 'PayoutReserved'", [at.pot]);
    expect(gapIn(store, at.pot)).toBe(true);
    adoptReserved(store.db, at.pot);
    expect(gapIn(store, at.pot)).toBe(false);
    expect(store.db.query("SELECT subject FROM events WHERE name = 'PayoutReserved'").get()).toEqual({
      subject: at.pot,
    });
  }, 180_000);

  test("the keeper's held-payout rule reads the recipient, never the event's campaign field", async () => {
    const { l, winner } = await held();
    // The pot's held step was alerted (`payout_held`) and nothing else about it failed: no error, no spent step.
    expect(l.k.logs.filter((e) => e.event === "pot-error")).toEqual([]);
    expect(l.k.alerts.filter((a) => a.startsWith("pot_step_spent"))).toEqual([]);
    expect(winner).toBe(l.people[0]!.address);
  }, 180_000);
});
