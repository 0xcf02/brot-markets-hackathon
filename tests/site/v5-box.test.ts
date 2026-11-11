/**
 * Purpose: the site's v5 rules, second part (Sprint 34; the first is v5-rules.test.ts): the creation
 *          box's v5 stops (a team key, the admin, a duplicate question, a credit, a duration under the minimum), a
 *          duration's deadline, a voucher that fits, the Crumbs read bound to its wallet (the text's domain and purpose
 *          checked before anything is signed, since the review round), and an old program's id.
 *          Filter: `bun test tests/ -t "site v5 box and wallet rules"`.
 * Version: 0.1.1 (the review round: the Crumbs text's domain and purpose)
 * Sprint:  34 (the site for v5)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner, getBase58Decoder } from "@solana/kit";
import { campaignAddress, JOIN_FLAGS, Origin, Status, Tier, type DecodedEvent } from "@brot/sdk/read";

import { cancelStateOf } from "../../app/features/campaign-page/cancel";
import { flagContextOf, flagsOf, marked } from "../../app/features/campaign-page/flags";
import { oldCampaignAddress } from "../../app/features/campaign-page/old-program";
import { linesOf, shareCardSvg } from "../../app/features/campaign-page/share-card";
import { bracketOf, bracketsOf, prizeWindowOf, usdOf } from "../../app/features/campaign-page/sponsor";
import { isBalanceText, readCrumbs } from "../../app/features/crumbs/crumbs-client";
import { turboView } from "../../app/features/entry/turbo";
import { voucherFits } from "../../app/features/entry/voucher";
import { receivedBy } from "../../app/features/my-entries/received";
import { creditsOf, v5Issues } from "../../app/features/open-campaign/check-v5";
import { EMPTY_DRAFT, resolveDeadline, secondsFrom } from "../../app/features/open-campaign/draft";
import { showcaseOf } from "../../app/features/showcase/showcase";
import { openedCampaign } from "../brot/flows";
import { openingWorld } from "../brot/opening";
import * as P from "../brot/program";
import { inputsOf } from "./support";

async function fixture() {
  const w = await openingWorld();
  const { campaign } = await openedCampaign(w, w.creator);
  const i = await inputsOf(w, campaign);
  return { w, c: i.campaign, config: i.config, now: i.chain.unixTimestamp };
}

describe("site v5 box and wallet rules", () => {
  test("the box's v5 stops: a team key, the admin, a duplicate, a credit, a duration under the minimum", async () => {
    const { w, config, now } = await fixture();
    const base = {
      draft: EMPTY_DRAFT,
      config,
      now,
      tier: Tier.Loaf,
      deadlineAt: now + 86_400n,
      duplicate: null,
      credits: null,
    };
    expect(v5Issues({ ...base, wallet: w.creator.address })).toEqual([]);
    expect(v5Issues({ ...base, wallet: w.team.address }).map((i) => i.tag)).toEqual(["Team key"]);
    expect(v5Issues({ ...base, wallet: config.admin }).map((i) => i.tag)).toEqual(["Admin key"]);
    expect(v5Issues({ ...base, wallet: null, duplicate: { address: "a", id: 7n } }).map((i) => i.tag)).toEqual([
      "Already open",
    ]);
    expect(
      v5Issues({ ...base, wallet: w.creator.address, draft: { ...EMPTY_DRAFT, credit: true } }).map((i) => i.tag),
    ).toEqual(["No credit"]);
    const credits = { loaf: 2, batch: 0, bakery: 0, expiresAt: now + 10n } as never;
    expect(creditsOf(credits, Tier.Loaf, now)).toBe(2);
    expect(creditsOf(credits, Tier.Batch, now)).toBe(0);
    expect(creditsOf(credits, Tier.Loaf, now + 10n)).toBe(0);
    const min = BigInt(config.schedule.minDurationSecs);
    expect(v5Issues({ ...base, wallet: null, deadlineAt: now + min }).map((i) => i.tag)).toEqual([
      "Deadline too close",
    ]);
    expect(v5Issues({ ...base, wallet: null, deadlineAt: secondsFrom(now, Number(min)) })).toEqual([]);
  });

  test("a duration becomes a deadline on the minute, with the minute to land, from the chain's clock", () => {
    expect(secondsFrom(1_000n, 900)).toBe(1_980n);
    expect(resolveDeadline({ secs: 900 }, 1_000n)).toBe(1_980n);
    expect(resolveDeadline({ secs: 900 }, null)).toBeNull();
  });

  test("a voucher fits a campaign: the baker's own, unexpired, reaching the minimum entry", async () => {
    const { c, config, now } = await fixture();
    const baker = (await generateKeyPairSigner()).address;
    const v = { baker, lamports: c.minEntryLamports, expiresAt: now + 60n, currency: c.currency } as never;
    expect(voucherFits(v, c, config, baker, now)).toBe(true);
    // 2026-11-11: a SOL voucher is never offered on a USDC campaign (its minimum is in units), nor the reverse.
    expect(voucherFits(v, { ...c, currency: 1 }, config, baker, now)).toBe(false);
    expect(voucherFits({ ...(v as object), currency: 1 } as never, c, config, baker, now)).toBe(false);
    expect(voucherFits(v, c, config, (await generateKeyPairSigner()).address, now)).toBe(false);
    expect(voucherFits(v, c, config, baker, now + 60n)).toBe(false);
    expect(voucherFits({ ...(v as object), lamports: c.minEntryLamports - 1n } as never, c, config, baker, now)).toBe(
      false,
    );
  });

  test("Crumbs: the text the wallet signs must be its balance read on brot.markets, and the answer its own", async () => {
    const wallet = (await generateKeyPairSigner()).address;
    const sig = new Uint8Array(64).fill(7);
    const tail = "\n\nURI: https://brot.markets\nVersion: 1\nChain ID: devnet\nNonce: " + "a".repeat(32);
    const read = (who: string) =>
      `brot.markets wants you to sign in with your Solana account:\n${who}\n\nShow my Crumbs balance.${tail}`;
    const answer = (message: string, owner: string) => async (url: string) =>
      new Response(
        JSON.stringify(
          url.endsWith("/challenge")
            ? { message, expires_at: "1" }
            : { wallet: owner, crumbs: "3", earned: "3", redeemed: "0", pending: 0, as_of_slot: "9" },
        ),
      );
    let signed = 0;
    const signMessage = async () => (signed++, sig);
    const ok = await readCrumbs({ wallet, signMessage, fetch: answer(read(wallet), wallet), base: "http://api" });
    expect(ok.crumbs).toBe("3");
    expect(isBalanceText(read(wallet), wallet)).toBe(true);
    const stranger = (await generateKeyPairSigner()).address;
    // Another wallet's text, a redemption, another domain: refused before the wallet is asked to sign anything.
    const refused = [
      read(stranger),
      read(wallet).replace("Show my Crumbs balance.", "Redeem 1000 Crumbs for US$2 of entry vouchers."),
      read(wallet).replace("brot.markets wants", "evil.example wants"),
      read(wallet).replace("URI: https://brot.markets", "URI: https://evil.example"),
    ];
    const before = signed;
    for (const message of refused) {
      await expect(
        readCrumbs({ wallet, signMessage, fetch: answer(message, wallet), base: "http://api" }),
      ).rejects.toThrow("not this wallet's Crumbs balance read");
    }
    expect(signed).toBe(before);
    // The ledger's answer for another wallet is refused too.
    await expect(
      readCrumbs({ wallet, signMessage, fetch: answer(read(wallet), stranger), base: "http://api" }),
    ).rejects.toThrow("another wallet");
    expect(getBase58Decoder().decode(sig).length).toBeGreaterThan(60);
  });

  test("an old program's campaign lives at another address than the same id under v5", async () => {
    expect(await oldCampaignAddress(42n)).not.toBe(await campaignAddress(42n));
    expect(await oldCampaignAddress(42n)).toBe(await oldCampaignAddress(42n));
  });
});
