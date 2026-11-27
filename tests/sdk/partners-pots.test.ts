/**
 * Purpose: the partners file's `pots` field (Sprint 52, carried from 51; lane qs's `PartnerWithPots` reads it): optional and
 *          nullable on a partner, so today's files parse as they did, a list of at most 50 `{ pot, opening }` (the pot's base58
 *          address and a positive whole opening), no address or opening outside that shape, no pot listed twice across the file,
 *          and content/partners.schema.json is the schema the zod one generates (scripts/check-content-schema.ts). Needs no binary.
 *          Filter: `bun test tests/ -t "the partners file's pots"`.
 * Version: 0.1.0
 * Sprint:  52 (lane qw)
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { parsePartners, partnersJsonSchema } from "@brot/sdk/schemas";

const POT = "5Rx8o5c5frxqF17mZwvTFg36ZcW5xU12ePojqDbj9n8o";
const OTHER = "6G2dTqhWbPAQJkh5qhTCGDEvuyLRX5PeCQm8W4BAuVN";
const partner = (over: Record<string, unknown> = {}) => ({ partner: "acme", name: "Acme", campaigns: [], ...over });
const parse = (...partners: Record<string, unknown>[]) => parsePartners(JSON.stringify(partners));
const refused = (...partners: Record<string, unknown>[]) => {
  try {
    parse(...partners);
    return "ok";
  } catch (e) {
    return (e as Error).message;
  }
};

describe("the partners file's pots", () => {
  test("a partner with no pots, with null and with a list parses; today's files are unchanged", () => {
    expect(parse(partner())[0]!.pots).toBeUndefined();
    expect(parse(partner({ pots: null }))[0]!.pots).toBeNull();
    expect(parse(partner({ pots: [] }))[0]!.pots).toEqual([]);
    expect(parse(partner({ pots: [{ pot: POT, opening: 1 }] }))[0]!.pots).toEqual([{ pot: POT, opening: 1 }]);
    // The committed file has none and still parses.
    expect(() => parsePartners(readFileSync("content/partners.json", "utf8"))).not.toThrow();
  });

  test("each pot is a base58 address and a positive whole opening; nothing else; at most 50; none twice in the file", () => {
    const bad: [string, unknown][] = [
      ["an address with a character base58 lacks", { pot: `${POT.slice(0, 40)}0OIl`, opening: 1 }],
      ["a short address", { pot: "abc", opening: 1 }],
      ["opening 0", { pot: POT, opening: 0 }],
      ["a fractional opening", { pot: POT, opening: 1.5 }],
      ["a text opening", { pot: POT, opening: "1" }],
      ["another field", { pot: POT, opening: 1, wallet: POT }],
      ["no opening", { pot: POT }],
    ];
    for (const [name, pot] of bad)
      expect([name, refused(partner({ pots: [pot] })).startsWith("partners[0].pots[0]")]).toEqual([name, true]);
    const fifty = Array.from({ length: 50 }, (_, i) => ({ pot: POT, opening: i + 1 }));
    expect(refused(partner({ pots: fifty }))).toBe("ok");
    expect(refused(partner({ pots: [...fifty, { pot: OTHER, opening: 1 }] }))).toContain("pots");
    // A pot belongs to one partner, once: the same (address, opening) twice in a partner or across two is refused; another opening is not.
    expect(
      refused(
        partner({
          pots: [
            { pot: POT, opening: 1 },
            { pot: POT, opening: 1 },
          ],
        }),
      ),
    ).toBe("partners[0].pots[1]: a pot belongs to one partner, once");
    expect(
      refused(
        partner({ pots: [{ pot: POT, opening: 1 }] }),
        partner({ partner: "beta", name: "Beta", pots: [{ pot: POT, opening: 1 }] }),
      ),
    ).toBe("partners[1].pots[0]: a pot belongs to one partner, once");
    expect(
      refused(
        partner({
          pots: [
            { pot: POT, opening: 1 },
            { pot: POT, opening: 2 },
          ],
        }),
      ),
    ).toBe("ok");
  });

  test("the committed JSON Schema is the one the zod schema generates, and it names the pots", () => {
    const committed = JSON.parse(readFileSync("content/partners.schema.json", "utf8"));
    expect(committed).toEqual(JSON.parse(JSON.stringify(partnersJsonSchema())));
    expect(JSON.stringify(committed)).toContain('"pots"');
  });
});
