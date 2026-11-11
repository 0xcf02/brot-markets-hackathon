/**
 * Purpose: the site's words follow D-m (campaign, entry, baker, creator, pot, YES/NO) and never the D6 table's old copy
 *          (proposal 0.4 §5.2: "mercado", "aposta", "apostar", "escolher um lado"), nor the English words the founder
 *          ruled out with them (market, bet, wager, odds, position, taking a side, trading, buying, redeeming) or a
 *          chance written as a price in cents. Every `copy*.ts` file of the site and the brand's lines are read as text;
 *          the brand, Brot Markets, is the one exception. Sprint 13 adds P1 §4.6's "Em vez de" column and the promises
 *          the site never makes (a price, a return, a yield, an automatic payout, a time), checked in every source
 *          file of the site, and the BP-5 line held in exactly one copy entry.
 *          Filter: `bun test tests/ -t "copy uses the campaign vocabulary"`.
 * Version: 0.4.2 (2026-11-03: copy files without their tests, and the team panel not held to the product words; 0.4.1, Sprint 37b: USDC allowed where the currency is named; 0.4.0, Sprint 34: v5's words, Bake-off and Fornada ruled out; 0.3.0, Sprint 13: P1 §4.6, the promises, BP-5, the mascot's retired line; after the reviews, content/*.md
 *          and the resolution post's template, and more ruled-out phrases)
 * Sprint:  11 (site: campaign page and entry); 13; 34; 37b
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const scan = (pattern: string) =>
  [...new Bun.Glob(pattern).scanSync({ cwd: "." })].filter(
    (f) => !f.includes("node_modules") && !f.includes("/.next/"),
  );
/** The copy files: `copy*.ts` without their tests (a test of the words is not copy), and the brand line. */
const FILES = [...scan("app/**/copy*.ts").filter((f) => !f.endsWith(".test.ts")), "app/lib/brand.ts"];
/** Every source file of the site, its tests aside: a phrase ruled out is ruled out everywhere, not only in copy. */
const SOURCES = [...scan("app/**/*.ts"), ...scan("app/**/*.tsx")].filter((f) => !f.endsWith(".test.ts"));
/** Public text outside app/ (the copy and legal reviews): the content the site publishes and the resolution post. */
const PUBLISHED = [...scan("content/**/*.md"), "scripts/team/resolution-post.template.txt"];

/** The D6 copy row's old words, then their English equivalents (memory of 2026-10-08; the prototype's word list). */
const FORBIDDEN: RegExp[] = [
  /\bmercados?\b/i,
  /\bapostas?\b/i,
  /\bapostar\b/i,
  /\bescolher um lado\b/i,
  /\bmarkets?\b/i,
  /\bbet(s|ting|tor|tors)?\b/i,
  /\bwagers?\b/i,
  /\bgambl\w*/i,
  /\bodds\b/i,
  /\bpositions?\b/i,
  /\b(take|pick|choose|taking|picking|choosing) (a|your|one|either) side\b/i,
  /\btrad(e|es|ed|ing)\b/i,
  /\bbuy(s|ing)?\b/i,
  /\bredeem\w*/i,
  /¢|\bcents\b/i,
  // Sprint 34: the Batch was once called "Bake-off", which moved to V2; the Fornada is V1, switched off.
  /\bbake-?offs?\b/i,
  /\bfornadas?\b/i,
];

/**
 * P1 §4.6, the "Em vez de" column (BP v0.0.4), in English and Portuguese: what the site never says. Then the promises
 * no screen makes while the product is on devnet (Sprint 13 security gate): a guaranteed return, a yield, a profit, a
 * time for a payout. "No oracle. Just me, reading." is the mascot's line the design direction retired (conflict 7).
 */
const RULED_OUT: RegExp[] = [
  /prediction markets?/i,
  /mercados? de previs[aã]o/i,
  /no human in the loop/i,
  /nenhum humano no circuito/i,
  /only (earn|make money) from the losing side/i,
  /s[oó] ganhamos do lado perdedor/i,
  /\balways wins?\b/i,
  /sempre ganha/i,
  /\bshare to (enter|join|get in|take a side)\b/i,
  /compartilhe para entrar/i,
  /\bno oracle\b/i,
  /\bsem or[aá]culo\b/i,
  /oracle-free/i,
  /\bpaid (out )?in minutes\b/i,
  /pago em minutos/i,
  /\binstant(ly)? (payout|paid)/i,
  /\bwin \d+ ?(x|times)\b/i,
  /ganhe \d+ vezes/i,
  /stablecoin|d[oó]lar digital/i,
  /just me, reading/i,
  /\bguarantee(d|s)?\b/i,
  /\brisk[- ]free\b/i,
  /\bcan'?t lose\b/i,
  /\byields?\b/i,
  /\bprofits?\b/i,
  /\bAPY\b|\bAPR\b/,
  /\bpaid automatically\b/i,
  /pago sozinho/i,
  /\bpaid (out )?(by itself|on its own)\b/i,
  /\bpays? as usual\b/i,
  /\bwithin \d+ (hours?|minutes?)\b/i,
  /\bfor a few minutes\b/i,
  /\btraders?\b/i,
  /\bhit rate\b/i,
];

/** BP-5's recommendation (P-9, open): the line the founder may change, written once. */
const BP5 = "No human picks the winner.";

/** Sprint 37b: USDC named only as a currency (an amount, "in USDC", a USDC campaign); RULED_OUT keeps the pitches. */
const USDC_AS_CURRENCY = [
  /(\d|\}|\bin|\bof|\bthe|\byour|\bmore|\bthese|\ba)\s+USDC\b/,
  /\bUSDC\s+(campaigns?|accounts?|entr(y|ies)|switch|units?|payouts?|amounts?|from|leaving)\b/,
  /\bUSDC(\.|,|:|"|`|\))/,
];

/** A file of the team panel (either path separator). */
const inTeamPanel = (file: string) => file.replaceAll("\\", "/").startsWith("app/features/admin/");

const PRODUCT_WORDS = /\b(campaigns?|entry|entries|bakers?|creator|pot|YES|NO)\b/;

/**
 * Sprint 34, v5's own words (with the copy owner [PROP]): each spelled one way, capitalised as a name, and each said
 * somewhere in the site's copy, so a screen of v5 speaks of Turbo, Crumbs, a voucher, a sponsor, a seeder, the three
 * tiers and a Levain credit, never of a "boost", "points shop", "coupon" or "airdrop".
 */
const V5_WORDS = [
  /\bTurbo\b/,
  /\bCrumbs\b/,
  /\bvouchers?\b/,
  /\bsponsors?\b/i,
  /\bseeders?\b/i,
  /\bLoaf\b/,
  /\bBatch\b/,
  /\bBakery\b/,
  /\bLevain credits?\b/,
];
const V5_NOT = [/\bboost(s|ed|ing)?\b/i, /\bpoints? shop\b/i, /\bcoupons?\b/i, /\bairdrops?\b/i];

describe("copy uses the campaign vocabulary", () => {
  test("the site has copy files, and none uses an old word", () => {
    expect(FILES.length).toBeGreaterThanOrEqual(8);
    expect(PUBLISHED.length).toBeGreaterThanOrEqual(4);
    const hits = [...FILES, ...PUBLISHED].flatMap((file) => {
      const text = readFileSync(file, "utf8").replace(/Brot Markets/g, "Brot");
      return FORBIDDEN.filter((word) => word.test(text)).map((word) => `${file}: ${word}`);
    });
    expect(hits).toEqual([]);
  });

  test("each copy file speaks in the product's words", () => {
    // The team panel (app/features/admin/) speaks to the team about its own tools, not to bakers: the old and
    // ruled-out words are checked there too, the product words are not required.
    for (const file of FILES.filter((f) => f !== "app/lib/brand.ts" && !inTeamPanel(f)))
      expect(`${file}: ${PRODUCT_WORDS.test(readFileSync(file, "utf8"))}`).toBe(`${file}: true`);
  });

  test("no source file of the site says what P1 §4.6 replaces, or promises a return, a yield or a time", () => {
    expect(SOURCES.length).toBeGreaterThan(50);
    const hits = [...SOURCES, ...PUBLISHED].flatMap((file) => {
      const text = readFileSync(file, "utf8");
      return RULED_OUT.filter((phrase) => phrase.test(text)).map((phrase) => `${file}: ${phrase}`);
    });
    expect(hits).toEqual([]);
  });

  test("v5's words are said in the site's copy, and their stand-ins never are", () => {
    const all = FILES.map((file) => readFileSync(file, "utf8")).join("\n");
    expect(V5_WORDS.filter((word) => !word.test(all)).map(String)).toEqual([]);
    const hits = FILES.flatMap((file) => {
      const text = readFileSync(file, "utf8");
      return V5_NOT.filter((word) => word.test(text)).map((word) => `${file}: ${word}`);
    });
    expect(hits).toEqual([]);
    expect(FORBIDDEN.some((word) => word.test("Join the Bake-off"))).toBe(true);
  });

  test("the copy names USDC only as a campaign's currency (Sprint 37b)", () => {
    const hits = FILES.flatMap((file) => {
      const text = readFileSync(file, "utf8");
      return [...text.matchAll(/\bUSDC\b/g)]
        .map((m) => text.slice(Math.max(0, (m.index ?? 0) - 24), (m.index ?? 0) + 30))
        .filter((around) => !USDC_AS_CURRENCY.some((rule) => rule.test(around)))
        .map((around) => `${file}: …${around}…`);
    });
    expect(hits).toEqual([]);
    expect(FILES.some((file) => /\bUSDC\b/.test(readFileSync(file, "utf8")))).toBe(true);
    const named = ["Join with 25 USDC", "Entries in USDC", "a USDC campaign"];
    for (const text of named) expect(USDC_AS_CURRENCY.some((rule) => rule.test(text))).toBe(true);
    expect(USDC_AS_CURRENCY.some((rule) => rule.test("USDC is the future"))).toBe(false);
    expect(RULED_OUT.some((phrase) => phrase.test("A USDC stablecoin pot"))).toBe(true);
  });

  test("BP-5's line lives in exactly one copy entry, so the founder's answer changes one string", () => {
    const holders = SOURCES.filter((file) => readFileSync(file, "utf8").includes(BP5));
    expect(holders).toEqual(["app/features/how/copy.ts"]);
  });

  test("the checks themselves catch the old words and the ruled-out phrases", () => {
    const old = ["Place your bet", "Buy YES shares", "Top markets", "Escolher um lado", "Faça sua aposta", "YES 62¢"];
    for (const text of old) expect(FORBIDDEN.some((word) => word.test(text))).toBe(true);
    expect(FORBIDDEN.some((word) => word.test("Join this campaign: your entry on YES goes into the pot"))).toBe(false);
    const ruled = [
      "No human in the loop.",
      "No oracle. Just me, reading.",
      "Paid in minutes",
      "Win 3x",
      "Share to take a side",
      "Guaranteed return",
      "Earn USDC yields",
    ];
    for (const text of ruled) expect(RULED_OUT.some((phrase) => phrase.test(text))).toBe(true);
    expect(RULED_OUT.some((phrase) => phrase.test("The result is read on-chain. No human picks the winner."))).toBe(
      false,
    );
  });
});
