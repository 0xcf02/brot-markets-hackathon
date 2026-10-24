/**
 * Purpose: the site's measurement is on only with both values and a clean https origin; anything else leaves it off.
 * Version: 0.1.0
 * Sprint:  captação 4 (operação e escala)
 */
import { describe, expect, test } from "bun:test";
import { umamiFrom } from "./umami";

const ID = "f1949a06-21f9-4924-8e83-f86b98859804";

describe("umamiFrom", () => {
  test("both values give the origin and the site", () => {
    expect(umamiFrom({ NEXT_PUBLIC_UMAMI_HOST: "https://stats.brot.markets", NEXT_PUBLIC_UMAMI_WEBSITE_ID: ID })).toEqual({
      origin: "https://stats.brot.markets",
      websiteId: ID,
    });
  });

  test("a missing value, an http origin, a path or a malformed id leave it off", () => {
    expect(umamiFrom({})).toBeNull();
    expect(umamiFrom({ NEXT_PUBLIC_UMAMI_HOST: "https://stats.brot.markets" })).toBeNull();
    expect(umamiFrom({ NEXT_PUBLIC_UMAMI_HOST: "http://stats.brot.markets", NEXT_PUBLIC_UMAMI_WEBSITE_ID: ID })).toBeNull();
    expect(umamiFrom({ NEXT_PUBLIC_UMAMI_HOST: "https://stats.brot.markets/x", NEXT_PUBLIC_UMAMI_WEBSITE_ID: ID })).toBeNull();
    expect(umamiFrom({ NEXT_PUBLIC_UMAMI_HOST: "https://stats.brot.markets", NEXT_PUBLIC_UMAMI_WEBSITE_ID: "1234" })).toBeNull();
  });
});
