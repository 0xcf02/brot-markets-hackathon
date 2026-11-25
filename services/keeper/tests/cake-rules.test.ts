/**
 * Purpose: the keeper's reading of a kind 19 Cake and its duties' small rules, pure (Sprint 47, lane qs): each missing
 *          record's window as `record_sources.rs` and `outcome.rs` place it (a price's grace, its measure after its
 *          baseline, a pool's epoch); `cake_resolve`'s decision (the backstop, the stale and exponent marks, a lapsed
 *          record, every record made); the pools' epochs E0 − 1 to E1; the retry budget and back-off; the pool
 *          update's wait; `cake_release`'s test; which posted price accounts a Cake still needs; and Pyth's service
 *          client (its request, the key only in its header, a refusal never carrying it) and settings.
 * Version: 0.1.1 (Sprint 48: the second read's test moved to second-read-cake.test.ts); Sprint: 47 (lane qs); 48
 */
import { describe, expect, test } from "bun:test";
import { CakeState, Format, SubjectSource, type Cake } from "@brot/sdk/read";

import { createCakeMemory, LONG_RETRY_MS, RETRY_FIRST_MS, SCAN_EVERY_MS, TASK_BUDGET } from "../src/cake-memory";
import { UPDATE_WAIT_SLOTS, updateDue } from "../src/cake-pool";
import { releasable } from "../src/cake-release";
import { bit, cakeDecidable, isHouseDemo, missingRecords, poolEpochs } from "../src/cake-rules";
import { loadHermesSettings } from "../src/config-hermes";
import { needsOf, proves, reclaimable, RECLAIM_MIN_SLOTS } from "../src/price-accounts";
import { hermesClient, HermesRefused } from "../src/pyth-hermes";

const D = 2_000_000n;
const O = 1_000_000n;
const G = 86_400;
const feed = (n: number) => new Uint8Array(32).fill(n);
const subject = (source: number, n: number) => ({
  source,
  field: 0,
  group: n,
  direction: 0,
  account: `Pool${n}`,
  feedId: feed(n),
});

type CakeOver = Partial<{
  sources: number[];
  recorded: number;
  stale: number;
  exp: number;
  state: CakeState;
  format: Format;
}>;
function cake(o: CakeOver = {}) {
  const sources = o.sources ?? [SubjectSource.PythPrice, SubjectSource.PythPrice];
  const reserved = new Uint8Array(107);
  new DataView(reserved.buffer).setUint32(0, o.stale ?? 0, true);
  new DataView(reserved.buffer).setUint32(4, o.exp ?? 0, true);
  return {
    state: o.state ?? CakeState.Open,
    format: o.format ?? Format.OverUnder,
    subjectCount: sources.length,
    subjects: sources.map((s, i) => subject(s, i + 1)),
    recorded: o.recorded ?? 0,
    content: { opensAt: O, deadlineAt: D, epochStart: 10n, epochEnd: 12n },
    priceGraceSecs: G,
    flags: 0,
    reserved,
    ownerTag: 2,
    owner: "Campaign",
    createdAt: O,
    createdSlot: 500n,
  } as unknown as Cake;
}
const windows = (c: Cake, now: bigint, epoch = 0n) => missingRecords(c, now, epoch).map((m) => m.window);

describe("a Cake's missing records and its decision", () => {
  test("a price's grace from its moment, its measure only after its baseline", () => {
    expect(windows(cake(), O - 1n)).toEqual(["later", "later", "later", "later"]);
    expect(windows(cake(), O)).toEqual(["due", "later", "due", "later"]);
    expect(windows(cake({ recorded: bit(0, 0) | bit(1, 0) }), D)).toEqual(["due", "due"]);
    expect(windows(cake(), O + BigInt(G) + 1n)).toEqual(["lapsed", "later", "lapsed", "later"]);
    expect(windows(cake({ recorded: bit(0, 0) }), D + BigInt(G) + 1n)).toEqual(["lapsed", "lapsed", "lapsed"]);
  });

  test("a pool's value only in its epoch: E0 for the baseline, E1 for the measure", () => {
    const c = cake({ sources: [SubjectSource.StakePoolYield, SubjectSource.StakePoolYield] });
    expect(windows(c, 0n, 10n)).toEqual(["due", "later", "due", "later"]);
    expect(windows(c, 0n, 12n)).toEqual(["lapsed", "due", "lapsed", "due"]);
    expect(poolEpochs(c)).toEqual({ from: 9n, to: 12n });
    expect(poolEpochs(cake())).toBeNull();
  });

  test("a source the keeper does not record (a pot's counter or curve) is never due, and waits for the 30-day limit", () => {
    const c = cake({ sources: [SubjectSource.PythPrice, SubjectSource.DbcGraduation] });
    // The price is due at its moment; the curve's records are lane qp's `what` 2 to 4, never the keeper's.
    expect(windows(c, O)).toEqual(["due", "later", "later", "later"]);
    expect(windows(c, 0n, 10n).slice(2)).toEqual(["later", "later"]);
    expect(windows(c, 0n, 99n).slice(2)).toEqual(["later", "later"]);
    const priced = cake({ sources: c.subjects.map((x) => x.source), recorded: bit(0, 0) | bit(0, 1) });
    expect(cakeDecidable(priced, D + 10n, 99n)).toBe(false);
    expect(cakeDecidable(priced, D + 2_592_001n, 0n)).toBe(true);
  });

  test("F5 on a price is a level: no baseline is missing, the measure is due at the deadline and never waits for one", () => {
    const c = cake({ sources: [SubjectSource.PythPrice], format: Format.Ranges });
    expect(missingRecords(c, D - 1n, 0n).map((m) => [m.what, m.window])).toEqual([[1, "later"]]);
    expect(missingRecords(c, D, 0n).map((m) => [m.what, m.window, m.at])).toEqual([[1, "due", D]]);
    expect(missingRecords(c, D + BigInt(G) + 1n, 0n).map((m) => m.window)).toEqual(["lapsed"]);
    // The same one-price Cake of another format still has its baseline, and its measure waits for it.
    expect(windows(cake({ sources: [SubjectSource.PythPrice] }), D, 0n)).toEqual(["lapsed", "later"]);
    expect(cakeDecidable(c, D + 10n, 0n)).toBe(false);
    expect(
      cakeDecidable(
        cake({ ...{ sources: [SubjectSource.PythPrice], format: Format.Ranges }, recorded: bit(0, 1) }),
        D + 10n,
        0n,
      ),
    ).toBe(true);
    expect(cakeDecidable(c, D + BigInt(G) + 1n, 0n)).toBe(true);
  });

  test("the Clock: the baseline due in E, the measure in E + 1, each lapsing when its epoch is over", () => {
    const c = cake({ sources: [SubjectSource.Clock], format: Format.Ranges }); // epochs 10 and 12 in this helper
    const rows = (epoch: bigint) => missingRecords(c, 0n, epoch).map((m) => [m.what, m.window, m.epoch, m.pool]);
    expect(rows(9n)).toEqual([
      [0, "later", 10n, undefined],
      [1, "later", 12n, undefined],
    ]);
    expect(rows(10n)).toEqual([
      [0, "due", 10n, undefined],
      [1, "later", 12n, undefined],
    ]);
    expect(rows(12n)).toEqual([
      [0, "lapsed", 10n, undefined],
      [1, "due", 12n, undefined],
    ]);
    expect(rows(13n).map((r) => r[1])).toEqual(["lapsed", "lapsed"]);
    expect(cakeDecidable(c, 0n, 10n)).toBe(false); // the baseline is due, not lapsed
    expect(cakeDecidable(c, 0n, 12n)).toBe(true); // a baseline nobody recorded: the program voids it as a missed window
    expect(
      cakeDecidable(
        cake({ ...{ sources: [SubjectSource.Clock], format: Format.Ranges }, recorded: bit(0, 0) }),
        0n,
        12n,
      ),
    ).toBe(false);
    expect(poolEpochs(c)).toBeNull(); // no pool to update
  });

  test("cake_resolve decides on the backstop, a mark, a lapsed record or every record made; never while open", () => {
    const all = bit(0, 0) | bit(0, 1) | bit(1, 0) | bit(1, 1);
    expect(cakeDecidable(cake(), O + 10n, 0n)).toBe(false);
    expect(cakeDecidable(cake({ recorded: all }), D + 10n, 0n)).toBe(true);
    expect(cakeDecidable(cake({ recorded: bit(0, 0), stale: bit(0, 0) }), O + 10n, 0n)).toBe(true);
    expect(cakeDecidable(cake({ exp: bit(1, 1) }), O + 10n, 0n)).toBe(true);
    expect(cakeDecidable(cake(), O + BigInt(G) + 1n, 0n)).toBe(true);
    expect(cakeDecidable(cake({ recorded: bit(0, 0) | bit(1, 0) }), D + 2_592_001n, 0n)).toBe(true);
    expect(cakeDecidable(cake({ recorded: all, state: CakeState.Resolved }), D + 10n, 0n)).toBe(false);
    expect(isHouseDemo({ flags: 1 })).toBe(true);
  });
});

describe("the duties' small rules", () => {
  test("a task retries after 1 minute doubling to 30; its budget spans the grace; spent, every 6 hours", () => {
    const m = createCakeMemory();
    expect(m.mayTry("k", 0)).toBe(true);
    expect(m.failed("k", 0)).toBe(false);
    expect([m.mayTry("k", RETRY_FIRST_MS - 1), m.mayTry("k", RETRY_FIRST_MS)]).toEqual([false, true]);
    let at = 0;
    let spentAt = 0;
    for (let i = 1; i < TASK_BUDGET; i++) {
      at += Math.min(RETRY_FIRST_MS * 2 ** (i - 1), 30 * 60_000);
      if (m.failed("k", at)) spentAt = at;
    }
    expect(spentAt).toBeGreaterThan(24 * 3_600_000); // the tries span a 24-hour price grace
    expect([m.mayTry("k", spentAt + LONG_RETRY_MS - 1), m.mayTry("k", spentAt + LONG_RETRY_MS)]).toEqual([false, true]);
    expect(m.mayScan(0)).toBe(true);
    m.scanned(0, false);
    expect([m.mayScan(SCAN_EVERY_MS), m.mayScan(2 * SCAN_EVERY_MS), m.scannedOnce]).toEqual([false, true, true]);
    m.done("k");
    expect(m.mayTry("k", 0)).toBe(true);
    expect([m.firstAlert("a"), m.firstAlert("a")]).toEqual([true, false]);
  });

  test("a pool's update is the keeper's only after the epoch's wait, and only when nobody ran it", () => {
    const start = 12n * 432_000n;
    expect(updateDue(11n, 12n, start + UPDATE_WAIT_SLOTS - 1n)).toBe(false);
    expect(updateDue(11n, 12n, start + UPDATE_WAIT_SLOTS)).toBe(true);
    expect(updateDue(12n, 12n, start + 10n * UPDATE_WAIT_SLOTS)).toBe(false);
  });

  test("cake_release's test: held never; another campaign at once; no campaign after the creation slot", () => {
    const at = { address: "CakeA" as never, cake: cake() };
    const held = { address: "Campaign", campaign: { kind: 19, metricAccount: "CakeA", opensAt: O } };
    const other = { address: "Campaign", campaign: { kind: 19, metricAccount: "CakeB", opensAt: O } };
    expect(releasable(at, new Map([["Campaign", held as never]]), 600n)).toBe(false);
    expect(releasable(at, new Map([["Campaign", other as never]]), 500n)).toBe(true);
    expect([releasable(at, new Map(), 500n), releasable(at, new Map(), 501n)]).toEqual([false, true]);
    expect(releasable({ ...at, cake: { ...cake(), ownerTag: 15 } as Cake }, new Map(), 900n)).toBe(false);
  });

  test("a posted price account is kept while a Cake needs its proof, reclaimed after", () => {
    const hex = (n: number) => Buffer.from(feed(n)).toString("hex");
    const needs = needsOf(cake());
    expect(needs).toEqual([
      { feed: hex(1), at: O },
      { feed: hex(1), at: D },
      { feed: hex(2), at: O },
      { feed: hex(2), at: D },
    ]);
    expect(needsOf(cake({ recorded: bit(1, 0) }), true)).toEqual([{ feed: hex(2), at: O }]);
    const p = { address: "P" as never, feed: hex(1), publishTime: O + 2n, prevPublishTime: O - 1n, postedSlot: 100n };
    expect([proves(p, needs[0]!), proves(p, needs[1]!), proves({ ...p, prevPublishTime: O }, needs[0]!)]).toEqual([
      true,
      false,
      false,
    ]);
    const old = 100n + RECLAIM_MIN_SLOTS;
    expect(reclaimable([p], needs, old)).toEqual([]);
    expect(reclaimable([p], [], old - 1n)).toEqual([]);
    expect(reclaimable([p], [], old)).toEqual([p]);
  });
});

describe("Pyth's service", () => {
  test("asks the first update at or after T for every feed, the key in its header only", async () => {
    const seen: { url: string; auth: string | null }[] = [];
    const answer = (status: number) =>
      (async (url: string, init: { headers: Record<string, string> }) => {
        seen.push({ url, auth: init.headers.authorization ?? null });
        return new Response(JSON.stringify({ binary: { encoding: "hex", data: [] } }), { status });
      }) as unknown as typeof fetch;
    const client = hermesClient({ url: "https://hermes.test/", apiKey: "SECRET", fetch: answer(200) });
    await expect(client.updateAt(["0xab", "cd"], 1_700n)).rejects.toThrow("no base64");
    expect(seen[0]).toEqual({
      url: "https://hermes.test/v2/updates/price/1700?ids[]=ab&ids[]=cd&encoding=base64&parsed=false",
      auth: "Bearer SECRET",
    });
    for (const [status, unfetchable] of [
      [403, true],
      [404, false],
      [429, false],
      [503, false],
    ] as const) {
      const refused = hermesClient({ url: "https://hermes.test", apiKey: "SECRET", fetch: answer(status) });
      const error = await refused.updateAt(["ab"], 1n).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(HermesRefused);
      expect([(error as HermesRefused).unfetchable, String((error as Error).message).includes("SECRET")]).toEqual([
        unfetchable,
        false,
      ]);
    }
  });

  test("its settings: the file only, Pyth's hosts over https, never a throw", () => {
    const key = "k".repeat(24);
    expect(loadHermesSettings({ KEEPER_HERMES_API_KEY: key }, () => key)).toEqual({ off: true });
    const file = { KEEPER_HERMES_API_KEY_FILE: "/run/credentials/k" };
    expect(loadHermesSettings(file, () => ` ${key} \n`)).toEqual({
      settings: { url: "https://hermes.pyth.network", apiKey: key },
    });
    const curl = `curl -H "Authorization: Bearer ${key}" https://hermes.pyth.network`;
    expect(loadHermesSettings(file, () => curl)).toMatchObject({ settings: { apiKey: key } });
    const refused = (env: Record<string, string>, read: () => string) =>
      (loadHermesSettings({ ...file, ...env }, read) as { refused: string }).refused;
    expect(refused({ KEEPER_HERMES_URL: "http://hermes.pyth.network" }, () => key)).toContain("https");
    expect(refused({ KEEPER_HERMES_URL: "https://evil.example" }, () => key)).toContain("host");
    expect(refused({ KEEPER_HERMES_URL: "pyth.dourolabs.app/hermes" }, () => key)).toContain("not a URL");
    expect(
      refused({}, () => {
        throw new Error("EACCES");
      }),
    ).toContain("cannot be read");
    expect(refused({}, () => "")).toContain("holds no key");
  });
});
