/**
 * Purpose: the price accounts the keeper posted for a pot's records are not reclaimed while the pot may still need them
 *          (Sprint 50, lane qs, the fix round: red team RT-7). The hourly scan runs once a pot is in view, even with no
 *          kind 19 campaign; it keeps a pot's proofs while the pot is open, in review or contested (a pot's Cake names the
 *          pot as its owner), and reclaims them once the pot is settled; and a record the program refused is retried with a
 *          fresh proof, since the posted account may be reclaimed before the retry. On LiteSVM with the binary, and a fake
 *          landing for the second test. Each fails at 295de9d2.
 * Version: 0.1.0
 * Sprint:  50 (lane qs: the fix round)
 */
import { expect, test } from "bun:test";
import { cakeAddress, Status } from "@brot/sdk/read";

import { later, laterSlot } from "../../../tests/brot/questions-cake-flow";
import { createCakeMemory, SCAN_EVERY_MS } from "../src/cake-memory";
import { cakeRecordIx } from "../src/cake-ix";
import { recordMoments, type Moment } from "../src/cake-moments";
import { proofKey } from "../src/cake-price";
import { cakeScan, scanWanted } from "../src/cake-scan";
import { KEY } from "./kit/accounts";
import { fakeLanding } from "./kit/fake-landing";
import { opened } from "./kit/pot-life";

const simulations = (calls: string[]) => calls.filter((c) => c === "simulateTransaction").length;

test("the scan keeps a pot's posted proofs while the pot needs them, and reclaims them once it is settled", async () => {
  const l = await opened(false, { own: true });
  later(l.w, 10n);
  expect((await l.k.cycle()).report.recorded).toBe(3); // the baselines: three proofs posted by the keeper, then recorded
  laterSlot(l.w, 2_000n); // past RECLAIM_MIN_SLOTS: only the pot's need keeps them
  const { view } = await l.k.cycle();
  expect(view.pots?.length).toBe(1);
  expect(scanWanted(view, false)).toBe(true); // a pot in view is reason enough for the scan
  const log = () => {};
  const before = simulations(l.k.chain.calls);
  const kept = await cakeScan(l.k.deps.memory, l.k.landing, view, 0, log);
  expect(kept).not.toBeNull();
  expect(kept!.posted).toBeGreaterThan(0);
  expect(simulations(l.k.chain.calls)).toBe(before); // nothing reclaimed: the open pot's records are not all made
  const done = { ...view, pots: view.pots!.map((p) => ({ ...p, pot: { ...p.pot, status: Status.Settled } })) };
  await cakeScan(l.k.deps.memory, l.k.landing, done, 2 * SCAN_EVERY_MS, log);
  expect(simulations(l.k.chain.calls)).toBeGreaterThan(before); // a settled pot needs none: its accounts are reclaimed
}, 120_000);

test("a record the program refused is retried with a fresh proof, not the posted account that may be gone", async () => {
  const owner = KEY(21);
  const cake = await cakeAddress(owner);
  const refuse: Uint8Array[] = [];
  const fake = fakeLanding(refuse);
  const ix = await cakeRecordIx(cake, owner, 0, 1, [KEY(10)]);
  refuse.push(new Uint8Array(ix.data!));
  const memory = createCakeMemory();
  let posted = 0;
  const deps = {
    memory,
    alerter: null,
    price: {} as never,
    log: () => {},
    postProofs: async (_: unknown, store: typeof memory, at: bigint, feeds: string[]) => {
      for (const feed of feeds)
        if (!store.proofs.has(proofKey(feed, at))) {
          posted++;
          store.proofs.set(proofKey(feed, at), KEY(10));
        }
      return { unproven: [], failed: null, wouldSend: false };
    },
  };
  const moment: Moment = {
    ...{ at: 100n, lastAt: 100n + 86_400n, grace: 86_400n },
    items: [{ cake, owner, subject: 0, what: 0, feed: "aa" }],
  };
  const report = { cakes: 0, recorded: 0, resolved: 0, poolsUpdated: 0, failed: 0 };
  const run = async (nowMs: number) =>
    recordMoments(
      { deps, landing: await fake.landing(), nowMs, report, alert: () => {}, now: 300n, inBudget: () => true } as never,
      new Map([[100n, moment]]),
    );
  expect(await run(0)).toBe(0); // refused
  expect(memory.proofs.size).toBe(0); // its proof is dropped: the scan may reclaim the account
  refuse.length = 0; // the program accepts it now
  expect(await run(3_600_000)).toBe(1);
  expect(posted).toBe(2); // the retry posted a fresh proof
});
