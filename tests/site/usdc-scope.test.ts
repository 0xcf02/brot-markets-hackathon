/**
 * Purpose: the USDC scope off-chain (2026-11-11, with the USDC switch going on for devnet): the program takes a USDC
 *          seeder entry and a USDC voucher load, the founders' scope does not (decision 2 of 2026-10-31; D-050: vouchers
 *          stay SOL), so nothing the site or the team's scripts ship builds one. A USDC added prize is in scope since
 *          2026-11-11 (Ronaldo: "pode fazer", its sponsor's BD paid in USDC). Read from the source: no site file or team
 *          script builds a seeder entry or an added prize by hand; the one added-prize preparation (the campaign page's
 *          sponsor panel, the SDK's `prepareSponsorPrize`) takes either currency; the one voucher load (the team panel's
 *          batch) passes neither a currency nor a token tail, so it is SOL; and a voucher is offered only on a campaign
 *          of its own currency (v5-box.test.ts). The local rehearsals (`scripts/surfpool/`, `scripts/e2e-v5/`) act on a
 *          throwaway chain and are left out.
 *          Filter: `bun test tests/ -t "USDC scope off-chain"`.
 * Version: 0.2.0 (the added prize in USDC; 0.1.0)
 * Sprint:  outside the roadmap (USDC on devnet, 2026-11-11)
 */
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = join(import.meta.dir, "../..");
const SKIP = new Set(["node_modules", ".next", "surfpool", "e2e-v5"]);

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const at = join(dir, name);
    if (statSync(at).isDirectory()) out.push(...sources(at));
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(at);
  }
  return out;
}

const SHIPPED = [...sources(join(ROOT, "app")), ...sources(join(ROOT, "scripts"))];
const using = (word: RegExp) => SHIPPED.filter((f) => word.test(readFileSync(f, "utf8"))).map((f) => relative(ROOT, f));

describe("USDC scope off-chain", () => {
  test("no site file or team script builds a seeder entry or an added prize by hand", () => {
    expect(using(/buildSeederJoinCampaign\s*\(/)).toEqual([]);
    expect(using(/buildSponsorAddPrize\s*\(/)).toEqual([]);
    expect(using(/buildSponsorJoinCampaign\s*\(/)).toEqual([]);
  });

  test("the one added-prize preparation, in either currency since 2026-11-11, says why a USDC account cannot pay", () => {
    expect(using(/prepareSponsorPrize\s*\(/)).toEqual(["app/features/campaign-page/sponsor-panel.tsx"]);
    const panel = readFileSync(join(ROOT, "app/features/campaign-page/sponsor-panel.tsx"), "utf8");
    // The SDK's preparation decides the currency from the campaign; the panel only words its `funds` stop.
    expect(panel).not.toContain("c.currency === 0 ?");
    expect(panel).toContain('p.stage === "funds"');
  });

  test("the one voucher load is the team panel's batch, with no currency and no token tail: SOL", () => {
    expect(using(/buildVoucherLoad\s*\(/)).toEqual(["app/features/admin/crumbs/voucher-batch.tsx"]);
    const batch = readFileSync(join(ROOT, "app/features/admin/crumbs/voucher-batch.tsx"), "utf8");
    const call = batch.slice(
      batch.indexOf("buildVoucherLoad({"),
      batch.indexOf("});", batch.indexOf("buildVoucherLoad({")),
    );
    expect(call).not.toMatch(/currency|usdc|mint/i);
  });
});
