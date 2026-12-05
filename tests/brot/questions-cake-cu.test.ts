/**
 * Purpose: section 13's budgets for kind 19 and the Cake, and section 8.2's transaction sizes on the real
 *          instructions (QUESTION-FORMATS-SPEC 1.0.3, the compact content of FD 2026-11-24): each measured instruction
 *          under its line (./questions-cake-cu.ts), and `cake_create` with the opening of each path, in SOL and USDC,
 *          on two prices, on two stake pools and on the largest shape, seven pool sizes (an eighth puts a wallet's USDC
 *          pair over, `shape.rs`, decision 15), and `reread_campaign` with four price proofs, each in a legacy
 *          transaction of one signature at most 1,232 bytes. Needs the SBF build (the devnet one). Filter:
 *          `bun test tests/ -t "kind 19 budgets"`; `BROT_PRINT_SIZES=1` prints the figures the session log carries.
 * Version: 0.2.0 (Sprint 47's fix round: the largest shape and one past it, coordinator M-1 and L-2)
 * Sprint:  47 (the Cake and kind 19)
 */
import { describe, expect, test } from "bun:test";
import type { Address, Instruction, KeyPairSigner } from "@solana/kit";

import * as P from "./program";
import { CAKE_BUDGETS, CAKE_CU, rereadWith } from "./questions-cake-cu";
import { openerOf, type Path } from "./questions-cake-flow";
import { cakeCreateIx, cakeWorld, Format, Source, type CakeAsk, type Subject } from "./questions-cake-kit";
import { POOL_A, POOL_B, sorted } from "./questions-cake-pools";
import { send } from "./setup";
import { LIMIT, size } from "./tx-size-kit";
import { buildHouseOpenCampaign, buildOpenCampaign, buildOpenWithCredit } from "@brot/sdk/tx";
import { generateKeyPairSigner } from "@solana/kit";

const print = process.env.BROT_PRINT_SIZES === "1";
/** The largest allowed shape's worst case, in bytes: seven pool sizes, a wallet's paid USDC pair (measured). */
const WORST = 1_224;

describe("kind 19 budgets", () => {
  for (const [name, make] of Object.entries(CAKE_CU)) {
    const line = CAKE_BUDGETS[name as keyof typeof CAKE_BUDGETS];
    test(`${name} stays under ${line.toLocaleString("en-US")} CU`, async () => {
      const { w, ix } = await make();
      const sent = await send(w, [ix]);
      if (!sent.ok) throw new Error(`${name}: ${sent.error}\n${sent.logs.join("\n")}`);
      if (print) console.log(`${String(sent.computeUnits).padStart(7)} CU  ${name}`);
      expect(Number(sent.computeUnits)).toBeLessThanOrEqual(line);
    });
  }

  test("cake_create with each opening, on two prices, two pools and seven pool sizes, SOL and USDC, fits 1,232 bytes", async () => {
    const w = await cakeWorld();
    const prices: Subject[] = [
      { source: Source.PythPrice, group: 0, feed: "SOL" as const },
      { source: Source.PythPrice, group: 1, feed: "ETH" as const },
    ];
    const pools: Subject[] = [
      { source: Source.StakePoolYield, group: 0, pool: POOL_A.at },
      { source: Source.StakePoolYield, group: 1, pool: POOL_B.at },
    ];
    const keys = await Promise.all(Array.from({ length: 8 }, async () => (await generateKeyPairSigner()).address));
    const sizeOf = (n: number): Subject[] =>
      sorted(keys.slice(0, n).map((at: Address) => ({ fixture: "", at }))).map((p) => ({
        source: Source.StakePoolSize,
        pool: p.at,
      }));
    const shapes: [string, Subject[], number][] = [
      ["two prices", prices, Format.Duel],
      ["two pools", pools, Format.Duel],
      ["seven pool sizes", sizeOf(7), Format.OverUnder],
      ["eight pool sizes", sizeOf(8), Format.OverUnder],
    ];
    const sizes: { name: string; bytes: number }[] = [];
    for (const [label, subjects, format] of shapes)
      for (const usdc of [false, true])
        for (const path of ["paid", "credit", "house"] as Path[]) {
          const ask: CakeAsk = { format, subjects, deadlineAt: 1_999_999_800n, usdc, epochStart: 1n };
          const opener = openerOf(w, path) as KeyPairSigner;
          const campaign = await P.campaignPda(77n);
          const pair = [await cakeCreateIx(opener, campaign, ask), await opening(w, path, ask, opener)];
          sizes.push({ name: `${label}, ${usdc ? "USDC" : "SOL"}, ${path}`, bytes: await size(pair, opener) });
        }
    if (print)
      for (const s of sizes)
        console.log(`${String(s.bytes).padStart(5)} ${String(LIMIT - s.bytes).padStart(5)}  ${s.name}`);
    const allowed = sizes.filter((s) => !s.name.startsWith("eight"));
    expect(allowed.filter((s) => s.bytes > LIMIT)).toEqual([]);
    // The largest shape's worst case, and one pool past the cap: over on a wallet's USDC paths (decision 15).
    expect(Math.max(...allowed.map((s) => s.bytes))).toBe(WORST);
    const past = sizes.filter(
      (s) => s.name.startsWith("eight") && s.name.includes("USDC") && !s.name.endsWith("house"),
    );
    expect(past.map((s) => s.bytes > LIMIT)).toEqual([true, true]);
  });

  test("reread_campaign with four price proofs fits 1,232 bytes", async () => {
    const who = await generateKeyPairSigner();
    const proofs = await Promise.all(Array.from({ length: 4 }, async () => (await generateKeyPairSigner()).address));
    const campaign = await P.campaignPda(78n);
    const bytes = await size([await rereadWith(campaign, await P.cakePda(campaign), proofs)], who);
    if (print)
      console.log(`${String(bytes).padStart(5)} ${String(LIMIT - bytes).padStart(5)}  reread_campaign, four proofs`);
    expect(bytes).toBeLessThanOrEqual(LIMIT);
  });
});

/** Today's opening of a kind 19 campaign on its Cake, by `path`, as the kit's openings build it. */
async function opening(w: Awaited<ReturnType<typeof cakeWorld>>, path: Path, a: CakeAsk, opener: KeyPairSigner) {
  const campaign = await P.campaignPda(77n);
  const cake = await P.cakePda(campaign);
  const question = {
    id: 77n,
    kind: 19,
    direction: 0,
    feedId: new Uint8Array(32),
    target: 0n,
    deadlineAt: a.deadlineAt,
    epoch: 0n,
    expectedParamsVersion: 1,
    currency: a.usdc ? 1 : 0,
  };
  const usdc = a.usdc ? w.usdc : undefined;
  let ix: Instruction;
  if (path === "paid") {
    const args = { ...question, tier: P.Tier.Loaf, maxLamports: 10n * P.SOL };
    ix = await buildOpenCampaign({ creator: opener, args, metricAccount: cake, usdc });
  } else if (path === "credit") {
    ix = await buildOpenWithCredit({
      creator: opener,
      args: { ...question, tier: P.Tier.Loaf },
      metricAccount: cake,
      usdc,
    });
  } else ix = await buildHouseOpenCampaign({ opener, args: question, metricAccount: cake, usdc });
  return ix;
}
