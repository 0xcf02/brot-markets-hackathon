/**
 * Purpose: the creation box's preview by tier (Sprint 24's review): the amount typed names the tier, and the preview
 *          says that tier's split and creator share (the Loaf 85/15 and 1%, the Batch 80/20 and 1.2%, the Bakery 75/25
 *          and 1.5%), never the Loaf's for every tier; the program then stores the same split.
 * Version: 0.0.1
 * Sprint:  24 (the review round)
 */
import { afterEach, describe, expect, test } from "bun:test";

import { decodeCampaign, splitOpening, Tier } from "@brot/sdk/read";

import { PREVIEW } from "../../app/features/open-campaign/copy";
import { MONEY } from "../../app/features/open-campaign/copy-money";
import { previewFacts } from "../../app/features/open-campaign/preview";
import { exactSol, shownTerms, usdSplit } from "../../app/features/open-campaign/quote";
import { readWorld } from "../../app/features/open-campaign/reads";
import { openingWorld } from "../brot/opening";
import * as P from "../brot/program";
import { expectOk } from "../brot/setup";
import { boxThenProgram, closeChains, PRICE_DRAFT } from "./open-cases";
import { rawOf } from "./support";

afterEach(closeChains);

const TIERS = [
  { tier: Tier.Loaf, usd: "500", prizeBps: 8_500, share: "1%" },
  { tier: Tier.Batch, usd: "2500", prizeBps: 8_000, share: "1.2%" },
  { tier: Tier.Bakery, usd: "10000", prizeBps: 7_500, share: "1.5%" },
];

describe("the preview by tier", () => {
  for (const t of TIERS) {
    test(`${Tier[t.tier]}: the preview's split and share are the tier's, and the program stores the same`, async () => {
      const w = await openingWorld();
      const draft = { ...PRICE_DRAFT, usd: t.usd };
      const { check, program, rpc } = await boxThenProgram(w, w.creator, draft);
      expect(check.args?.tier).toBe(t.tier);
      const world = await readWorld(rpc);
      expect(shownTerms(world.config!, check.args?.tier)).toMatchObject({
        priceUsd: BigInt(t.usd),
        prizeBps: t.prizeBps,
      });
      const facts = previewFacts({
        draft,
        check,
        world,
        slot: { status: "checking" },
        names: [],
        wallet: w.creator.address,
      });
      const q = check.quote!;
      const split = usdSplit(q.openingUsd, t.prizeBps);
      expect(facts.money[0]).toBe(PREVIEW.opening(exactSol(q.paid), split.total, split.prize, split.fee));
      expect(facts.money.at(-1)).toBe(MONEY.onEntries("10%", t.share));
      expectOk(await program());
      const stored = decodeCampaign(rawOf(w, await P.campaignPda(check.args!.id)));
      expect([stored.openingPaidLamports, stored.prizeLamports]).toEqual([
        q.paid,
        splitOpening(q.paid, t.prizeBps).prize,
      ]);
    });
  }
});
