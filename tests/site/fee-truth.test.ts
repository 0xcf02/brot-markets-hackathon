/**
 * Purpose: the fee page and the campaign page say what the program does (Sprint 36 lane s36f1; decision coverage
 *          D-075, D-107, D-090; red team L-1): the example's rates are the configs' defaults (devnet's and mainnet's
 *          init params); a house campaign's share is Brot's and its winners split what the SDK's mirror of the program
 *          gives, 9.5 SOL on the 6/4 example; "What Brot keeps" names the house share, the Turbo fee, Brot's part of an
 *          added prize and a refunded voucher's principal; a no-entry void follows its cause (Sprint 35's F-02) and no
 *          sentence says Brot keeps the opening fee "whatever the cause", in any copy module under app/ (the fix
 *          round: the creation box and the record page). Filter: `bun test tests/site -t "fee truth"`.
 * Version: 0.2.1 (Sprint 47: no copy module names Brot as a void's cause; 0.2.0, the fix round: every copy module
 *          scanned)
 * Sprint:  36 (pre-beta verification), fix lane s36f1; 47
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { SettleMode, snapshot, turboSnapshot } from "@brot/sdk/read";

import { PAGE } from "../../app/features/campaign-page/copy";
import { STATES } from "../../app/features/campaign-page/copy-states";
import { NOTICES } from "../../app/features/entry/copy";
import { FEES } from "../../app/features/fees/copy";
import { EXAMPLE, perOne, RATES, solText, splitExamples } from "../../app/features/fees/example";
import { MONEY, NO_ENTRY_RULE } from "../../app/features/open-campaign/copy-money";
import { TEAM_REASON } from "../../app/features/record/copy";
import { COPY_MODULES, matching } from "./copy-literals";

const params = (path: string) => JSON.parse(readFileSync(path, "utf8"));
const CONFIGS = [params("deploy/devnet/init-params.json"), params("deploy/mainnet/init-params.mainnet.json")];

describe("fee truth: the pages say what the program does", () => {
  test("the example's rates are the configs' defaults, devnet's and mainnet's", () => {
    for (const c of CONFIGS) {
      expect(RATES.feeBps).toBe(c.feeBps);
      expect(RATES.oneSidedFeeBps).toBe(c.oneSidedFeeBps);
      expect(RATES.creatorShareBps).toBe(c.tiers.tiers[0].creatorShareBps);
      expect(RATES.houseShareBps).toBe(c.limits.houseShareBps);
    }
  });

  test("a house campaign: no prize, its share to Brot, and the winners split the SDK's 9.5 SOL on the 6/4 example", () => {
    const { house } = splitExamples();
    // The program's snapshot cuts no share by who opened (snapshot.rs: creator_is_team false); collect_fee keeps it.
    const s = snapshot({
      verdict: { kind: "Yes" },
      yesTotal: EXAMPLE.yes,
      noTotal: EXAMPLE.no,
      lateYes: 0n,
      lateNo: 0n,
      prize: 0n,
      openingFee: 0n,
      feeBps: RATES.feeBps,
      oneSidedFeeBps: RATES.oneSidedFeeBps,
      creatorShareBps: RATES.houseShareBps,
      creatorIsTeam: false,
    });
    expect(house.winners).toBe(s.distributable);
    expect(house.winners).toBe(9_500_000_000n);
    const sentence = FEES.house(RATES.houseShareBps, solText(house.winners), perOne(house.perOneMilli));
    expect(sentence).toContain("splits 9.5 SOL, 1.583 per 1");
    expect(sentence).toContain("1% of the entries in this example, goes to Brot");
    expect(sentence).not.toMatch(/no creator share/);
  });

  test("What Brot keeps: the house share, the Turbo fee, an added prize's Brot part, a refunded voucher's principal", () => {
    const keeps = FEES.keeps.join(" ");
    for (const words of [
      "house share of all the entries",
      "The Turbo fee, when Turbo is on: a part of the losing side's Turbo",
      "or nobody entered and it resolved YES or NO",
      "Brot's part of an added prize",
      "A void, or the cancel of a house campaign, returns it to the sponsor",
      "The principal of an entry paid with a voucher, whenever that entry is refunded",
      "Brot's fee vault, never to the baker",
    ])
      expect(keeps).toContain(words);
    // The Turbo fee comes from the losing side only, and only in a split (the configs' turboFeeBps, 20%).
    for (const c of CONFIGS) {
      const bps = c.limits.turboFeeBps;
      expect(turboSnapshot(SettleMode.Split, 5n, 0n, bps).fee).toBe(0n);
      expect(turboSnapshot(SettleMode.Split, 5n, 100n, bps).fee).toBe(20n);
      expect(turboSnapshot(SettleMode.Refund, 5n, 100n, bps).fee).toBe(0n);
    }
    expect(FEES.creator.join(" ")).toContain("its house share goes to Brot");
    expect(FEES.openingFree).toContain("their house share goes to Brot");
    expect(FEES.refunds.join(" ")).toContain("The part of an entry a voucher paid is never refunded to the baker");
    // The fix round (red team L6): sponsors can add a prize to a house campaign, so it has no *opening* prize.
    expect(FEES.house(100, "9.5", "1.583")).toContain("no opening prize");
  });

  test("a no-entry void follows its cause (F-02); no sentence keeps the opening fee whatever the cause", () => {
    expect(FEES.voidEmpty).toContain("the opening fee comes back when the void was a technical failure");
    expect(FEES.voidEmpty).toContain("Brot keeps it when the creator cancels");
    const every = JSON.stringify({ FEES: { ...FEES }, STATES: { ...STATES } });
    expect(every).not.toMatch(/whatever the cause|whenever nobody enters|with no creator share/);
    expect(STATES.emptyPaid).toContain("decided with nobody in it");
    expect(STATES.splitHouse("YES", 100)).toContain("Brot's house share of 1%");
    expect(STATES.refunded).toContain("What a voucher paid goes back to Brot's fee vault");
  });

  test("no copy module anywhere under app/ keeps the opening fee of a no-entry void whatever its cause (F-02)", () => {
    expect(COPY_MODULES.length).toBeGreaterThan(20);
    // The creation box and the record page said so until the fix round (the coordinator's H-1).
    const old =
      /whatever the cause|whenever nobody enters|never on a campaign with no entry|even when Brot's service caused a void|unless nobody had entered/i;
    expect(matching(old)).toEqual([]);
    expect(NO_ENTRY_RULE).toContain("the opening fee comes back too on the voids the fees page lists");
    expect(MONEY.feeNote).toContain("whether or not anyone entered");
    expect(TEAM_REASON.TeamHouseFailure).toBe("The opening fee goes back to whoever opened it.");
  });

  test("Sprint 47, the no-cause rule [FD 2026-11-24]: no copy module names Brot as a void's cause", () => {
    expect(matching(/Brot's fault|the cause was Brot's|caused by Brot/i)).toEqual([]);
    // [ORCH 2026-11-24, decision 30] Nor "Brot's service" in a void line, outside the fees page Ronaldo approved.
    const service = matching(/Brot's service (missed|misses)/i).filter((hit) => !hit.startsWith("app/features/fees/"));
    expect(service).toEqual([]);
  });

  test("the entry panel and the campaign header say a house campaign's share is Brot's, never a creator's", () => {
    expect(NOTICES.fee(1_000, 100, true)).toBe(
      "Brot keeps 10% of the losing side, and its house share of 1% of the entries: a house campaign has no creator.",
    );
    expect(NOTICES.fee(1_000, 100)).toContain("The creator gets 1% of the entries.");
    expect(PAGE.openedByTeam).toContain("its house share goes to Brot");
  });
});
