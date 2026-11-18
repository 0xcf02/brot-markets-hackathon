/**
 * Purpose: P-1's copy at the three openings, on the binary (QUESTION-FORMATS-SPEC 1.0.2 section 7.10): a kind 0 or 8
 *          campaign opened by a wallet (paid), a KOL (credit) or the house opener (house) holds the formats section's
 *          `price_failure_house` at offset 765; 0 while the section is unset, which never refuses an opening of today's
 *          kinds, 0 or 1 as the admin set it; gold inside its window copies it too; any other kind keeps 0 with the
 *          switch on. Needs the SBF build (devnet). Filter: `bun test tests/ -t "P-1's copy"`.
 * Version: 0.1.0
 * Sprint:  45 (P-1)
 */
import { describe, expect, test } from "bun:test";

import { BTC_PRICE, openPriceCampaign } from "./flows";
import { creditOpened, houseOpened, type RolesWorld } from "./free-openings";
import type * as I from "./instructions";
import { otherKind, tryOpen } from "./opening";
import { clockAt, P1_BYTE, p1World, utc, version, XAU_FEED_ID } from "./p1-support";
import * as P from "./program";
import { fixtureBytes, MINT_OFFSETS, setFixture } from "./readers";
import { accountData, expectOk, now } from "./setup";

/** A kind 0 question (above 110%, the default) or a kind 8 one (at the price now), `days` long. */
async function question(w: RolesWorld, kind: number, days: bigint, over: Partial<I.OpenArgs> = {}) {
  const base = { kind, expectedParamsVersion: await version(w), deadlineAt: now(w.client) + days * P.DAY, ...over };
  return kind === P.ReaderKind.PriceAtClose ? { ...base, target: BTC_PRICE } : base;
}

/** Opens one campaign by each of the three openings, each its own question, and returns each one's byte. */
async function bytesOf(w: RolesWorld, kind: number, over: Partial<I.OpenArgs> = {}) {
  const paid = await openPriceCampaign(w, w.creator, await question(w, kind, 1n, over));
  expectOk(paid.sent);
  const credit = await creditOpened(w, w.kol, await question(w, kind, 2n, over));
  const house = await houseOpened(w, w.opener, await question(w, kind, 3n, over));
  return [paid, credit, house].map(({ campaign }) => accountData(w, campaign)[P1_BYTE]);
}

describe("P-1's copy at the three openings", () => {
  for (const kind of [P.ReaderKind.PriceTouch, P.ReaderKind.PriceAtClose]) {
    test(`kind ${kind}: the section unset opens as today and copies 0`, async () => {
      expect(await bytesOf(await p1World("unset"), kind)).toEqual([0, 0, 0]);
    });

    test(`kind ${kind}: the switch at 0 copies 0, at 1 copies 1, at each opening`, async () => {
      expect(await bytesOf(await p1World(0), kind)).toEqual([0, 0, 0]);
      expect(await bytesOf(await p1World(1), kind)).toEqual([1, 1, 1]);
    });

    test(`kind ${kind}: gold inside its window copies the switch as a crypto feed does`, async () => {
      const w = await p1World(1);
      await clockAt(w, utc(0, 1));
      // Monday 01:00 UTC, deadlines on Tuesday, Wednesday and Thursday at 01:00: all inside gold's window.
      expect(await bytesOf(w, kind, { feedId: XAU_FEED_ID })).toEqual([1, 1, 1]);
    });
  }

  test("a kind that reads no Pyth feed keeps 0 with the switch on", async () => {
    const w = await p1World(1);
    const wif = setFixture(w.client, "mint-wif").address;
    const supply = new DataView(fixtureBytes("mint-wif").buffer).getBigUint64(MINT_OFFSETS.supply, true);
    const over = { ...otherKind(P.ReaderKind.SupplyAtMost, supply / 2n), expectedParamsVersion: await version(w) };
    const opened = await tryOpen(w, w.creator, over, { slots: { metric: wif } });
    expectOk(opened.sent);
    expect(accountData(w, opened.campaign)[P1_BYTE]).toBe(0);
  });
});
