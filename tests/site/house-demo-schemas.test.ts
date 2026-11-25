/**
 * Purpose: lane qs's `house_demo` on the openings route and the read API's campaigns (Sprint 49's fix round): the
 *          SDK's schemas take it optional and nullable, `null` or absent meaning "maybe a demonstration" (the site hides a
 *          win on a House opening then), and a value that is not a boolean is `null`, never a failed page. Needs no binary.
 *          Filter: `bun test tests/ -t "house_demo on the list items"`.
 * Version: 0.1.0
 * Sprint:  49 (lane qw)
 */
import { describe, expect, test } from "bun:test";

import { OpeningLabelSchema, PublicCampaignSchema } from "@brot/sdk/schemas";

const OPENING = {
  campaign: "4h6FYbK7f75c1vKxGdu83yWi2H31diLjxS1xbQGhMap9",
  opening: 1,
  id: "7",
  opens_at: "1800000000",
  creator: "4h6FYbK7f75c1vKxGdu83yWi2H31diLjxS1xbQGhMap9",
  creator_is_team: true,
  origin: "House",
  closed: false,
};

describe("house_demo on the list items", () => {
  test("an opening takes true, false, null and absent; anything else is null", () => {
    const parse = (extra: object) => OpeningLabelSchema.parse({ ...OPENING, ...extra }).house_demo;
    expect(parse({ house_demo: true })).toBe(true);
    expect(parse({ house_demo: false })).toBe(false);
    expect(parse({ house_demo: null })).toBeNull();
    expect(parse({})).toBeUndefined();
    expect(parse({ house_demo: "yes" })).toBeNull();
  });

  test("a read API campaign's field is the same, and never a strict cake on an opening", () => {
    const field = PublicCampaignSchema.shape.house_demo;
    expect([field.parse(true), field.parse(false), field.parse(null), field.parse(undefined)]).toEqual([
      true,
      false,
      null,
      undefined,
    ]);
    expect(field.parse(1)).toBeNull();
    expect(OpeningLabelSchema.parse({ ...OPENING, cake: { format: 7 } }).cake).toEqual({ format: 7 });
  });
});
