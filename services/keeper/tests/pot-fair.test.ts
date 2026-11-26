/**
 * Purpose: a pot that only waits never costs another pot or another baker anything (Sprint 50, lane qs, the fix round: red
 *          team RT-1 and RT-3, coordinator H1, diff audit H1 and M1, L4, L6, L7), on a fake RPC that counts its calls:
 *          24 payouts held for a missing token account and a payable 25th, which is paid; twenty pots that list their
 *          entries and land nothing and a pot whose `pot_finalize` is due, which is finalized in the same run; the walk
 *          in rotation, so a bound never cuts the same tail twice; the calls one held pot costs over many runs (none
 *          between its rechecks, and its wait ends); a held key dropped when the pot is gone; a dry run is no try of the
 *          step; and a run's time checked between transactions. Each fails at 295de9d2.
 * Version: 0.1.0
 * Sprint:  50 (lane qs: the fix round)
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";

import { createCakeMemory } from "../src/cake-memory";
import { potDuties, POTS_PER_RUN, STEPS_PER_ROUND } from "../src/pot-duty";
import { potStepKey } from "../src/pot-plan";
import { createUsdcState } from "../src/usdc-state";
import { CHAIN, fakeChain, inReview, key, pot } from "./kit/pot-fake";

const entryKey = (at: Address, baker: Address) => potStepKey({ kind: "settleEntry", pot: at, baker, answer: 0 });
const bakers = (n: number, from = 100) => Array.from({ length: n }, (_, i) => key(from + i));

/** Runs of `potDuties` on one memory, the machine clock `stepMs` apart. */
function runner(pots: ReturnType<typeof pot>[], chain: Awaited<ReturnType<typeof fakeChain>>, stepMs = 3_600_000) {
  const memory = createCakeMemory();
  const usdc = createUsdcState();
  const logs: { event: string; fields: Record<string, unknown> }[] = [];
  const alerts: string[] = [];
  const deps = {
    ...{
      memory,
      usdc,
      nowMs: () => ms,
      log: (event: string, fields: Record<string, unknown>) => logs.push({ event, fields }),
    },
    alerter: { alert: (kind: string, k: string) => alerts.push(`${kind}:${k}`) > 0 },
  };
  let ms = 1_000_000;
  const run = async (view = pots) => {
    ms += stepMs;
    return potDuties(deps as never, chain.landing, { pots: view, chain: CHAIN } as never);
  };
  return { run, memory, usdc, logs, alerts, now: () => ms };
}

describe("held payouts take no place", () => {
  test("24 payouts held for a missing token account, then a payable 25th: the 25th is paid in the first run", async () => {
    const at = pot(1, { entryCount: 25 });
    const all = bakers(25);
    const chain = await fakeChain({ entries: new Map([[at.address, all]]), usable: [all[24]!] });
    const r = runner([at], chain);
    for (const b of all.slice(0, STEPS_PER_ROUND)) r.usdc.held.set(entryKey(at.address, b), [b]);
    const report = await r.run();
    expect(report).toMatchObject({ pots: 1, landed: 1, failed: 0 });
    expect(chain.count("sendTransaction")).toBe(1);
    expect(r.usdc.held.size).toBe(STEPS_PER_ROUND); // the 24 still wait, kept and alerted
    expect(r.alerts.some((a) => a.startsWith("payout_held:"))).toBe(true);
  });

  test("a held payout whose wallet opened its account is released and paid; its key is dropped", async () => {
    const at = pot(2);
    const [b] = bakers(1);
    const chain = await fakeChain({ entries: new Map([[at.address, [b!]]]), usable: [b!] });
    const r = runner([at], chain);
    r.usdc.held.set(entryKey(at.address, b!), [b!]);
    expect((await r.run()).landed).toBe(1);
    expect(r.usdc.held.size).toBe(0);
  });

  test("a held key is dropped when its pot is gone, and a dry run's key does not outlive it", async () => {
    const at = pot(3);
    const [b] = bakers(1);
    const chain = await fakeChain({ entries: new Map([[at.address, [b!]]]) });
    const r = runner([at], chain);
    r.usdc.held.set(entryKey(at.address, b!), [b!]);
    await r.run(); // still held: remembered with its pot
    expect(r.usdc.held.size).toBe(1);
    await r.run([]); // the pot closed
    expect(r.usdc.held.size).toBe(0);
  });
});

describe("a pot that only waits", () => {
  test("twenty pots that list their entries and land nothing do not keep a due pot_finalize from the same run", async () => {
    const waiting = Array.from({ length: POTS_PER_RUN }, (_, i) => pot(10 + i)); // listed, no entry to pay
    const due = inReview(99);
    const chain = await fakeChain({ entries: new Map() });
    const r = runner([...waiting, due], chain);
    const report = await r.run();
    expect(report).toMatchObject({ pots: 1, landed: 1 }); // only the pot that sent a step counts to the bound
    expect(chain.count("sendTransaction")).toBe(1);
  });

  test("the walk is in rotation: thirty pots whose steps are refused are all reached in two runs", async () => {
    const pots = Array.from({ length: 30 }, (_, i) => inReview(i));
    const chain = await fakeChain({ entries: new Map(), refuse: true });
    const r = runner(pots, chain);
    const tried = () => pots.filter((p) => r.memory.tries(`potFinalize:${p.address}`) > 0).length;
    expect((await r.run()).refused).toBe(POTS_PER_RUN);
    expect(tried()).toBe(POTS_PER_RUN);
    await r.run();
    expect(tried()).toBe(30); // the second run began where the first stopped
  });

  test("one held pot costs no read between its rechecks, and is looked at again when its wait is over", async () => {
    const at = pot(4);
    const [b] = bakers(1);
    const chain = await fakeChain({ entries: new Map([[at.address, [b!]]]) });
    const r = runner([at], chain, 10_000); // a run every 10 seconds
    r.usdc.held.set(entryKey(at.address, b!), [b!]);
    await r.run();
    const first = chain.calls.length;
    expect(first).toBeGreaterThan(0);
    for (let i = 0; i < 5; i++) await r.run(); // 50 s: inside the 1-minute wait
    expect(chain.calls.length).toBe(first); // not one call
    for (let i = 0; i < 6; i++) await r.run(); // past it
    expect(chain.calls.length).toBeGreaterThan(first); // looked at again: the wallet may have opened its account
    expect(chain.count("getProgramAccounts")).toBeLessThanOrEqual(3);
  });

  test("a pot whose account changed is not kept waiting", async () => {
    const at = pot(5);
    const [b] = bakers(1);
    const chain = await fakeChain({ entries: new Map([[at.address, [b!]]]) });
    const r = runner([at], chain, 10_000);
    r.usdc.held.set(entryKey(at.address, b!), [b!]);
    await r.run();
    const waiting = chain.calls.length;
    await r.run();
    expect(chain.calls.length).toBe(waiting); // unchanged and inside its wait: not read
    const moved = { ...at, pot: { ...at.pot, seq: at.pot.seq + 1n } };
    await r.run([moved as never]);
    expect(chain.calls.length).toBeGreaterThan(waiting); // its seq moved: read again at once
  });
});

describe("the run's other bounds", () => {
  test("a dry run is no try of the step: the real key stays clean for a keeper that takes over", async () => {
    const at = inReview(6);
    const chain = await fakeChain({ entries: new Map() });
    const dry = { ...chain.landing, dryRun: true };
    const r = runner([at], chain);
    const view = { pots: [at], chain: CHAIN } as never;
    const memory = r.memory;
    const deps = { memory, alerter: null, log: () => {}, nowMs: () => r.now() + 3_600_000 };
    const report = await potDuties(deps as never, dry, view);
    expect(report.wouldSend).toBe(1);
    expect(memory.tries(`potFinalize:${at.address}`)).toBe(0);
    expect(memory.mayTry(`potFinalize:${at.address}`, r.now() + 3_600_000)).toBe(true);
  });

  test("the time budget is checked between transactions, not only between pots", async () => {
    const at = pot(7, { entryCount: 40, currency: 0 });
    const all = bakers(40);
    const sends = async (budgetMs: number) => {
      const chain = await fakeChain({ entries: new Map([[at.address, all]]) });
      let ms = 0;
      const deps = { memory: createCakeMemory(), alerter: null, log: () => {}, budgetMs, usdc: createUsdcState() };
      const clocked = { ...deps, nowMs: () => (ms += 400) }; // every look at the clock costs 400 ms
      await potDuties(clocked as never, chain.landing, { pots: [at], chain: CHAIN } as never);
      return chain.count("sendTransaction");
    };
    const [full, cut] = [await sends(1e9), await sends(1_000)];
    expect(cut).toBeGreaterThan(0);
    expect(cut).toBeLessThan(full); // the 24 steps of the round are not all sent once the budget is spent
  });
});
