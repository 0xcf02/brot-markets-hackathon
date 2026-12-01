/**
 * Purpose: the read API serves `house_demo` for kinds 9 to 18 from the campaign account's own `origin` (Sprint 54, lane qs; QUESTION-FORMATS-SPEC
 *          sections 5.3 and 7.9): a house opening of a demonstration kind is `true`, a wallet's (paid or by credit) is `false`, `cake` stays `null`
 *          and the object keeps every field it had; kinds below 9 stay `false` whatever their origin and kind 19 keeps the indexer's word (`null`
 *          with none). No cluster; the account is a captured campaign re-encoded with another kind and origin.
 * Version: 0.1.0
 * Sprint:  54 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { decodeCampaign, getCampaignDecoder, Origin, PROGRAM_ID, ReaderKind } from "@brot/sdk/read";

import { getCampaignEncoder } from "../../../packages/sdk/src/idl/generated/accounts";
import { toCampaign } from "../src/dto";
import type { Row } from "../src/snapshot";
import { captures } from "./capture-kit";

const capture = captures()[0]!;
const base = getCampaignDecoder().decode(capture.bytesOf(capture.campaigns[0]!.address));

/** The captured campaign as another kind with another origin, as the snapshot would hold it. */
function rowOf(kind: number, origin: number): Row {
  const data = new Uint8Array(getCampaignEncoder().encode({ ...base, kind, origin } as never));
  const campaign = decodeCampaign({ owner: PROGRAM_ID, data });
  return { address: capture.campaigns[0]!.address, campaign, view: { state: "Open", reviewEndsAt: null } } as unknown as Row;
}

describe("house_demo of a campaign by kind and origin", () => {
  const demoKinds = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18];
  test("kinds 9 to 18: a house opening is a demonstration, a paid or credit one is not, with no cake", () => {
    for (const kind of demoKinds) {
      const [house, paid, credit] = [Origin.House, Origin.Paid, Origin.Credit].map((o) => toCampaign(rowOf(kind, o)));
      expect([house!.house_demo, paid!.house_demo, credit!.house_demo]).toEqual([true, false, false]);
      expect([house!.cake, house!.kind]).toEqual([null, ReaderKind[kind]]);
    }
  });

  test("kinds 0 to 8 are never one, whatever the origin; kind 19 is the indexer's word, null when it has none; the keys do not change", () => {
    for (const kind of [0, 1, 2, 3, 4, 5, 7, 8]) expect(toCampaign(rowOf(kind, Origin.House)).house_demo).toBe(false);
    const cake = toCampaign(rowOf(ReaderKind.CakeAnswer, Origin.House));
    expect([cake.house_demo, cake.cake]).toEqual([null, null]);
    expect(Object.keys(toCampaign(rowOf(11, Origin.House))).sort()).toEqual(Object.keys(toCampaign(rowOf(0, Origin.House))).sort());
    expect(toCampaign(rowOf(11, Origin.House), { houseDemo: false }).house_demo).toBe(true); // the account's origin, not a label that lags
  });
});
