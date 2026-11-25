/**
 * Purpose: QUESTION-FORMATS-SPEC 1.0.2 section 8.2's transaction sizes, measured on Sprint 44's scaffold for every
 *          opening path (./tx-size-kit.ts): each case fits 1,232 bytes or is named in OVER_LIMIT, which only shrinks.
 *          A case over the limit and not named fails; a named case that now fits fails, so its name comes off the
 *          list. Each counter subject costs 33 bytes (its key and its index), operators cost nothing (fixed-width
 *          arguments), and a level format's four live prices cost what four counters do.
 * Version: 0.2.0 (Sprint 49: the pot's openings take the compact content, so every pot case fits, ten counter
 *          subjects included, on every path and in both currencies; 0.1.3, Sprint 47's fix round: kind 19's closed
 *          list fits, an eighth pool does not; 0.1.1, Sprint 46: kinds 9 and 10)
 * Sprint:  44 (the fix round; it replaces scripts/measure-tx-size.ts); 46; 47; 49. Needs no binary. BROT_PRINT_SIZES=1
 *          prints the table the session log carries.
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner } from "@solana/kit";

import {
  build,
  caseName,
  cases,
  clockStakeOpenings,
  LIMIT,
  size,
  type Case,
  type Currency,
  type Path,
} from "./tx-size-kit";

const WAITS = "waits for the opening route (§8.2), Sprint 47/49";

/** The cases above 1,232 bytes, each waiting for the opening route the founder chooses; operators do not count. */
function over(path: Path, currency: Currency, counters: number[], level = false): [string, string][] {
  const name = (subjects: Case["subjects"]) => caseName({ path, currency, subjects, operators: false });
  const names = counters.map((n) => name({ counters: n }));
  return [...names, ...(level ? [name({ level: 4 })] : [])].map((n) => [n, WAITS]);
}
const range = (from: number, to = 10) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

const OVER_LIMIT: ReadonlyMap<string, string> = new Map([
  // Sprint 49: `PotContent` (153 bytes for the canonical 370) saves 217 bytes on each pot opening: none is over.
  // Sprint 47: `cake_create`'s compact content (FD 2026-11-24) saves 248 bytes; what stays over is a wallet's USDC
  // pair with 8 accounts after `cake_create`'s slots or more and the house's with 10. A Cake of this build passes one
  // there per stake pool, so its closed list stops pool sizes at 7 in all (`shape.rs`, decision 15): see below.
  ...over("kind 19 + user_open_campaign", "USDC", range(8)),
  ...over("kind 19 + user_open_with_credit", "USDC", range(8)),
  ...over("kind 19 + house_open_campaign", "USDC", range(10)),
]);

type Measured = Case & { name: string; bytes: number };
async function measureAll(): Promise<Measured[]> {
  const who = await generateKeyPairSigner();
  const out: Measured[] = [];
  for (const c of cases()) out.push({ ...c, name: caseName(c), bytes: await size(await build(c, who), who) });
  return out;
}
const measured = await measureAll();

describe("the opening transactions' sizes (section 8.2)", () => {
  test("every case fits 1,232 bytes, or is named over the limit, and every name is still over", () => {
    const wrong = measured.flatMap((m) => {
      const listed = OVER_LIMIT.has(m.name);
      if (m.bytes > LIMIT && !listed) return [`${m.name}: ${m.bytes} bytes and not on the list`];
      if (m.bytes <= LIMIT && listed) return [`${m.name}: fits now (${m.bytes} bytes); take it off the list`];
      return [];
    });
    expect(wrong).toEqual([]);
    const names = new Set(measured.map((m) => m.name));
    expect([...OVER_LIMIT.keys()].filter((name) => !names.has(name))).toEqual([]);
    for (const tag of OVER_LIMIT.values()) expect(tag).toBe(WAITS);
  });

  test("a counter costs 33 bytes, the operators nothing, and a level format four counters", () => {
    const bytes = (c: Pick<Case, "path" | "currency" | "operators">, subjects: Case["subjects"]) =>
      measured.find(
        (m) =>
          m.path === c.path &&
          m.currency === c.currency &&
          m.operators === c.operators &&
          caseName(m) === caseName({ ...c, subjects }),
      )!.bytes;
    for (const m of measured.filter((x) => "counters" in x.subjects && x.subjects.counters < 10)) {
      const n = (m.subjects as { counters: number }).counters;
      expect(bytes(m, { counters: n + 1 }) - m.bytes).toBe(33);
      if (n === 4) expect(bytes(m, { level: 4 })).toBe(m.bytes);
      if (m.operators) expect(bytes({ ...m, operators: false }, m.subjects)).toBe(m.bytes);
    }
  });

  test("the free openings pass no payer token account: a USDC tail of 3 accounts, 4 for a paid one", () => {
    const at = (path: Path, currency: Currency) =>
      measured.find((m) => m.path === path && m.currency === currency && caseName(m).endsWith(" 0 counters"))!.bytes;
    expect(at("house_pot_open", "USDC") - at("house_pot_open", "SOL")).toBe(3 * 33);
    expect(at("pot_open credit", "USDC") - at("pot_open credit", "SOL")).toBe(3 * 33);
    expect(at("pot_open paid", "USDC") - at("pot_open paid", "SOL")).toBe(4 * 33);
    expect(at("kind 19 + user_open_campaign", "USDC") - at("kind 19 + user_open_campaign", "SOL")).toBe(4 * 33);
    expect(at("kind 19 + house_open_campaign", "USDC") - at("kind 19 + house_open_campaign", "SOL")).toBe(3 * 33);
  });
});

/** `shape.rs`'s `POOL_SIZE_MAX`, the most pools a Cake of this build passes (ORCH 2026-11-24, decision 15). */
const CAKE_POOLS_MAX = 7;

describe("kind 19's closed list (Sprint 47's fix round, decision 15)", () => {
  test("every kind 19 pair up to seven pools fits 1,232 bytes on every path; an eighth puts a wallet's USDC pair over", () => {
    const pools = (m: Measured) => ("counters" in m.subjects ? m.subjects.counters : 4);
    const pairs = measured.filter((m) => m.path.startsWith("kind 19") && "counters" in m.subjects);
    const allowed = pairs.filter((m) => pools(m) <= CAKE_POOLS_MAX);
    expect(allowed.filter((m) => m.bytes > LIMIT).map((m) => m.name)).toEqual([]);
    expect(Math.max(...allowed.map((m) => m.bytes))).toBe(1_224);
    const wallet = (m: Measured) => m.currency === "USDC" && !m.path.endsWith("house_open_campaign");
    const past = pairs.filter((m) => pools(m) === CAKE_POOLS_MAX + 1 && wallet(m));
    // Paid and credit, each with and without operators (fixed-width arguments: the same bytes).
    expect(past.length).toBe(4);
    expect(past.every((m) => m.bytes > LIMIT)).toBe(true);
  });
});

describe("the pot's openings (Sprint 49, section 13)", () => {
  test("ten subjects fit 1,232 bytes on every path, in SOL and in USDC; the worst is a wallet's paid USDC opening", () => {
    const pots = measured.filter((m) => !m.path.startsWith("kind 19"));
    expect(pots.filter((m) => m.bytes > LIMIT).map((m) => m.name)).toEqual([]);
    const at = (path: Path, currency: Currency) =>
      measured.find((m) => m.path === path && m.currency === currency && caseName(m).endsWith(" 10 counters"))!.bytes;
    expect([at("pot_open paid", "SOL"), at("pot_open credit", "SOL"), at("house_pot_open", "SOL")]).toEqual([
      1_073, 1_073, 1_094,
    ]);
    expect([at("pot_open paid", "USDC"), at("pot_open credit", "USDC"), at("house_pot_open", "USDC")]).toEqual([
      1_205, 1_172, 1_193,
    ]);
    expect(Math.max(...pots.map((m) => m.bytes))).toBe(1_205);
  });
});

describe("kinds 9 and 10's openings (Sprint 46)", () => {
  test("each of today's three openings of kinds 9 and 10, in SOL and USDC, fits 1,232 bytes", async () => {
    const who = await generateKeyPairSigner();
    const sizes = await Promise.all(
      (await clockStakeOpenings(who)).map(async (o) => ({ ...o, bytes: await size([o.ix], who) })),
    );
    expect(sizes).toHaveLength(12);
    expect(sizes.filter((s) => s.bytes > LIMIT).map((s) => s.name)).toEqual([]);
    if (process.env.BROT_PRINT_SIZES === "1")
      for (const s of sizes)
        console.log(`${String(s.bytes).padStart(5)} ${String(LIMIT - s.bytes).padStart(5)}  ${s.name}`);
  });
});

if (process.env.BROT_PRINT_SIZES === "1") {
  for (const m of measured.filter((x) => !x.operators))
    console.log(`${String(m.bytes).padStart(5)} ${String(LIMIT - m.bytes).padStart(5)}  ${m.name}`);
}
