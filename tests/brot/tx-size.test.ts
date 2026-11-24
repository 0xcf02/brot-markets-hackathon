/**
 * Purpose: QUESTION-FORMATS-SPEC 1.0.2 section 8.2's transaction sizes, measured on Sprint 44's scaffold for every
 *          opening path (./tx-size-kit.ts): each case fits 1,232 bytes or is named in OVER_LIMIT, which only shrinks.
 *          A case over the limit and not named fails; a named case that now fits fails, so its name comes off the
 *          list. Each counter subject costs 33 bytes (its key and its index), operators cost nothing (fixed-width
 *          arguments), and a level format's four live prices cost what four counters do.
 * Version: 0.1.2 (Sprint 47: kind 19's pair with the compact content; 0.1.1, Sprint 46: kinds 9 and 10)
 * Sprint:  44 (the fix round; it replaces scripts/measure-tx-size.ts); 46; 47. Needs no binary. BROT_PRINT_SIZES=1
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
  ...over("house_pot_open", "SOL", range(8)),
  ...over("house_pot_open", "USDC", range(5)),
  ...over("pot_open paid", "SOL", range(9)),
  ...over("pot_open paid", "USDC", range(5)),
  ...over("pot_open credit", "SOL", range(9)),
  ...over("pot_open credit", "USDC", range(6)),
  // Sprint 47: `cake_create`'s compact content (FD 2026-11-24) saves 248 bytes; what stays over is a wallet's USDC
  // pair with 8 counters or more and the house's with 10, which no Cake of Sprint 47 opens (it reads no counter).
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
