/**
 * Purpose: one campaign per question on the binary (V5-PROGRAM-SPEC section 5.9, I19): the opening computes the
 *          question key, creates its marker at `["question", key]` and names both in `CampaignOpened`; a second opening
 *          of the same question is `DuplicateQuestion` whoever asks it, also with a deadline in the same grid step;
 *          the next step or another target is a new question (a price target cannot be both above and below the
 *          price, so the direction byte is the host test's); `close_campaign` refuses any marker
 *          but the stored one (`PdaMismatch`). The cancel's close and the reopening are in cancel-campaign.test.ts,
 *          the key's bytes against the program's in programs/brot-markets/tests/open_v5_rules.rs.
 * Version: 0.0.2 (Sprint 24's review: a marker at the stored address naming another campaign)
 * Sprint:  24 (core rules)
 */
import { describe, expect, test } from "bun:test";
import { type Address } from "@solana/kit";

import { readCampaign } from "./flows";
import { tryHouseOpen } from "./free-openings";
import * as S from "./instructions-settlement";
import { decode } from "./layouts";
import { openingWorld, tryOpen, type OpeningWorld } from "./opening";
import * as P from "./program";
import { cancelCampaignIx, injectMarker, onGrid, questionKeyOf, questionMarkerOf, storedQuestion } from "./question";
import { accountData, balance, expectError, expectOk, fundedWallet, now, send } from "./setup";
import { QUESTION_MARKER } from "./structs-v5";

const GRID = 300n;

/** The opening's question as the kit names it, from what `tryOpen` sent. */
const asked = (args: { target: bigint; deadlineAt: bigint }) => ({
  kind: P.ReaderKind.PriceTouch,
  direction: P.Direction.Above,
  metric: P.BTC_USD_ACCOUNT,
  target: args.target,
  deadlineAt: args.deadlineAt,
  epoch: 0n,
});

/** A deadline 10 s into a grid step about a week ahead, so a later one in the same step stays in it. */
const stepped = (w: OpeningWorld) => onGrid(now(w.client) + 7n * P.DAY, Number(GRID)) + 10n;

describe("the question marker", () => {
  test("the opening creates it at the key's address and names both in the campaign and in CampaignOpened", async () => {
    const w = await openingWorld();
    const { sent, args, campaign } = await tryOpen(w, w.creator);
    const opened = expectOk(sent).events.find((e) => e.name === "CampaignOpened")?.data;
    const key = questionKeyOf(asked(args));
    const marker = await questionMarkerOf(asked(args));
    expect(storedQuestion(w, campaign)).toBe(marker);
    expect(decode(QUESTION_MARKER, accountData(w, marker))).toMatchObject({ tag: 8, version: 1, campaign });
    expect(decode(QUESTION_MARKER, accountData(w, marker)).key_hash).toEqual(key);
    expect(opened).toMatchObject({ question: marker });
    expect(opened?.question_key).toEqual(key);
  });

  test("the same question twice is DuplicateQuestion, whoever asks it the second time", async () => {
    const w = await openingWorld();
    const first = await tryOpen(w, w.creator);
    expectOk(first.sent);
    const same = { target: first.args.target, deadlineAt: first.args.deadlineAt };
    expectError((await tryOpen(w, w.creator, same)).sent, "DuplicateQuestion");
    expectError((await tryOpen(w, await fundedWallet(w), same)).sent, "DuplicateQuestion");
    // Every opening creates the marker (section 5.9): a house opening by a team key asks the same question too.
    expectError((await tryHouseOpen(w, w.team, same)).sent, "DuplicateQuestion");
  });

  test("a deadline in the same grid step asks the same question; the next step or another target do not", async () => {
    const w = await openingWorld();
    const deadlineAt = stepped(w);
    const first = await tryOpen(w, w.creator, { deadlineAt });
    expectOk(first.sent);
    const target = first.args.target;
    expectError((await tryOpen(w, w.creator, { target, deadlineAt: deadlineAt + 200n })).sent, "DuplicateQuestion");
    expectOk((await tryOpen(w, w.creator, { target, deadlineAt: deadlineAt + GRID })).sent);
    expectOk((await tryOpen(w, w.creator, { target: target + 1n, deadlineAt })).sent);
  });
});

describe("close_campaign and the marker", () => {
  /** A cancelled campaign with its prize and fee paid out, ready to close. */
  async function closable(w: OpeningWorld) {
    const { campaign, vault } = await tryOpen(w, w.creator);
    expectOk(await send(w, [await cancelCampaignIx(w.creator, campaign)]));
    const feeVault = await P.feeVaultPda();
    expectOk(await send(w, [S.settlePrizeIx(campaign, vault, w.creator.address)]));
    expectOk(await send(w, [S.collectFeeIx(campaign, vault, feeVault)]));
    return { campaign, vault, feeVault };
  }

  test("refuses another campaign's marker and the campaign in the marker's slot (PdaMismatch)", async () => {
    const w = await openingWorld();
    const other = await tryOpen(w, w.creator);
    expectOk(other.sent);
    const { campaign, vault, feeVault } = await closable(w);
    const close = (question: Address) =>
      send(w, [S.closeCampaignIx(campaign, vault, w.creator.address, feeVault, question)]);
    expectError(await close(storedQuestion(w, other.campaign)), "PdaMismatch");
    expectError(await close(campaign), "PdaMismatch");
    expectOk(await close(storedQuestion(w, campaign)));
    // The other campaign's marker is untouched.
    expect(readCampaign(w, other.campaign).question).toBe(storedQuestion(w, other.campaign));
    expect(accountData(w, storedQuestion(w, other.campaign)).length).toBe(80);
  });

  test("refuses a marker at the stored address that names another campaign (PdaMismatch)", async () => {
    const w = await openingWorld();
    const { campaign, vault, feeVault } = await closable(w);
    const stored = storedQuestion(w, campaign);
    const key = decode(QUESTION_MARKER, accountData(w, stored)).key_hash as Uint8Array;
    // The same key and address, rewritten to name another campaign (Sprint 24's review).
    expect(await injectMarker(w, (await tryOpen(w, w.creator)).campaign, key)).toBe(stored);
    const close = S.closeCampaignIx(campaign, vault, w.creator.address, feeVault, stored);
    expectError(await send(w, [close]), "PdaMismatch");
    expect(balance(w, campaign)).toBeGreaterThan(0n);
  });
});
