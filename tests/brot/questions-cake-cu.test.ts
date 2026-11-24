/**
 * Purpose: section 13's budgets for kind 19 and the Cake, and section 8.2's transaction sizes on the real
 *          instructions (QUESTION-FORMATS-SPEC 1.0.3, the compact content of FD 2026-11-24): each measured instruction
 *          under its line (./questions-cake-cu.ts), and `cake_create` with the opening of each path, in SOL and USDC,
 *          on two prices and on two stake pools, and `reread_campaign` with four price proofs, each in a legacy
 *          transaction of one signature at most 1,232 bytes. Needs the SBF build (the devnet one). Filter:
 *          `bun test tests/ -t "kind 19 budgets"`; `BROT_PRINT_SIZES=1` prints the figures the session log carries.
 * Version: 0.1.0
 * Sprint:  47 (the Cake and kind 19)
 */
import { describe, expect, test } from "bun:test";
import type { Instruction, KeyPairSigner } from "@solana/kit";

import * as P from "./program";
import { CAKE_BUDGETS, CAKE_CU, rereadWith } from "./questions-cake-cu";
import { openerOf, type Path } from "./questions-cake-flow";
import { cakeCreateIx, cakeWorld, Format, Source, type CakeAsk } from "./questions-cake-kit";
import { POOL_A, POOL_B } from "./questions-cake-pools";
import { send } from "./setup";
import { LIMIT, size } from "./tx-size-kit";
import { buildHouseOpenCampaign, buildOpenCampaign, buildOpenWithCredit } from "@brot/sdk/tx";
import { generateKeyPairSigner } from "@solana/kit";

const print = process.env.BROT_PRINT_SIZES === "1";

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

  test("cake_create with each opening, on two prices and on two pools, in SOL and USDC, fits 1,232 bytes", async () => {
    const w = await cakeWorld();
    const prices = [
      { source: Source.PythPrice, group: 0, feed: "SOL" as const },
      { source: Source.PythPrice, group: 1, feed: "ETH" as const },
    ];
    const pools = [
      { source: Source.StakePoolYield, group: 0, pool: POOL_A.at },
      { source: Source.StakePoolYield, group: 1, pool: POOL_B.at },
    ];
    const sizes: { name: string; bytes: number }[] = [];
    for (const subjects of [prices, pools])
      for (const usdc of [false, true])
        for (const path of ["paid", "credit", "house"] as Path[]) {
          const ask: CakeAsk = { format: Format.Duel, subjects, deadlineAt: 2_000_000_000n, usdc, epochStart: 1n };
          const opener = openerOf(w, path) as KeyPairSigner;
          const campaign = await P.campaignPda(77n);
          const pair = [await cakeCreateIx(opener, campaign, ask), await opening(w, path, ask, opener)];
          const name = `${subjects === prices ? "two prices" : "two pools"}, ${usdc ? "USDC" : "SOL"}, ${path}`;
          sizes.push({ name, bytes: await size(pair, opener) });
        }
    if (print)
      for (const s of sizes)
        console.log(`${String(s.bytes).padStart(5)} ${String(LIMIT - s.bytes).padStart(5)}  ${s.name}`);
    expect(sizes.filter((s) => s.bytes > LIMIT)).toEqual([]);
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
