/**
 * Purpose: a wallet's worst page stays under the read API's cap (Sprint 49's fix round, lane qs; diff audit 2;
 *          src/api/wallet-pages.ts, routes.ts): a wallet's rows now carry each kind 19 opening's `cake`, up to ten price
 *          subjects of a 64-character feed id each. The page the route serves at its largest `limit` (500 rows, every
 *          one a ten-subject duel, every number at its widest) is built from a real row of that question and must fit
 *          `INDEXER_MAX_BYTES` (1,048,576, services/api/src/indexer-proxy.ts), or the read API refuses the answer and
 *          "My entries" fails for that wallet. The test also pins the route's largest `limit` to 500, so the figure
 *          cannot drift from what it measures.
 * Version: 0.1.0
 * Sprint:  49 (lane qs, the fix round)
 */
import { describe, expect, test } from "bun:test";
import { Format, SubjectSource, type CakeQuestion } from "@brot/sdk/read";

import { INDEXER_MAX_BYTES } from "../../api/src/indexer-proxy";
import { born, C, duel, get, indexed } from "./cake-born";
import * as K from "./cake-chain";
import { B1 } from "./cake-won";
import { SOL, txOf } from "./fake-chain";
import * as V from "./fake-chain-v5";

/** Five against five: ten price subjects, the most a Cake reads (the program's `MAX_SUBJECTS`). */
const widest: CakeQuestion = {
  ...duel,
  format: Format.Duel,
  subjects: Array.from({ length: 10 }, (_, i) => ({ source: SubjectSource.PythPrice, group: i % 2, feedIndex: i })),
  deadlineAt: K.DEADLINE,
};
const MAX = "18446744073709551615";

describe("a wallet's worst page", () => {
  test("500 rows of ten-subject Cakes, every number at its widest, fit the read API's cap", async () => {
    const store = await indexed([born(widest), txOf("b", 11, [V.join(C, 1n, B1, 0, SOL, [SOL, 0n])])]);
    const path = `/api/v1/wallets/${B1}/entries`;
    const one = await get(store, path);
    const [row] = one.items;
    expect(row.cake.subjects).toHaveLength(10);
    const wide = {
      ...row,
      ...{ id: MAX, yes: MAX, no: MAX, received: MAX, opening: 1_000_000, entries: 999_999 },
      ...{ first_slot: "999999999999", last_slot: "999999999999" },
    };
    const page = JSON.stringify({ ...one, items: Array.from({ length: 500 }, () => wide) });
    const bytes = new TextEncoder().encode(page).length;
    console.log(`a 500-row page of ten-subject Cakes: ${bytes} bytes of ${INDEXER_MAX_BYTES}`);
    expect(bytes).toBeLessThan(INDEXER_MAX_BYTES);
    // The figure is the route's own largest page: 500 is allowed, 501 is refused.
    expect((await get(store, `${path}?limit=500`)).items).toHaveLength(1);
    expect((await get(store, `${path}?limit=501`)).error.code).toBe("bad_parameter");
  });
});
