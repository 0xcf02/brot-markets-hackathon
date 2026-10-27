/**
 * Purpose: what a prize's settlement returned, split by its add's parts (V5-PROGRAM-SPEC 1.0.5 §5.5; Sprint 26's open
 *          item 6; Sprint 33), no cluster: on a void (or a house campaign's cancel) the program returns the pot part
 *          and Brot's part together, on a one-sided pot the pot part alone, in a Split nothing; the campaign's row adds
 *          the pot parts to `sponsor_prize_returned` and Brot's parts to `sponsor_brot_returned`, keeps
 *          `sponsor_brot_lamports`, and each `sponsor_prizes` row keeps its own `prize_returned` and `brot_returned`.
 * Version: 0.0.1
 * Sprint:  33 (the team panel; the off-chain half of Sprint 26's rule)
 */
import { describe, expect, test } from "bun:test";

import { splitReturned } from "../src/campaign-row-v5";
import { openStore } from "../src/db/store";
import { createIngest } from "../src/ingest";
import { ADDR, noLive, scripted, txOf } from "./fake-chain";
import * as V from "./fake-chain-v5";

const [C1, C2, S1, S2, S3] = [ADDR(2), ADDR(4), ADDR(5), ADDR(6), ADDR(7)];
const [POT, BROT] = [4_000_000_000n, 1_000_000_000n];

async function ingested() {
  const store = openStore(":memory:");
  const script = {
    txs: [
      txOf("a", 10, [V.openedV5(C1)]),
      txOf("b", 11, [V.prizeAdded(C1, 1n, S1, false, POT, BROT, 1)]),
      txOf("c", 12, [V.prizeAdded(C1, 2n, S2, false, POT / 2n, BROT / 2n, 2)]),
      txOf("d", 13, [V.prizeSettled(C1, 3n, S1, POT + BROT)]), // a void: both parts back
      txOf("e", 14, [V.prizeSettled(C1, 4n, S2, POT / 2n)]), // a one-sided pot: the pot part only
      txOf("f", 15, [V.openedV5(C2, { id: 8n })]),
      txOf("g", 16, [V.prizeAdded(C2, 1n, S3, false, POT, BROT, 1)]),
      txOf("h", 17, [V.prizeSettled(C2, 2n, S3, 0n)]), // a Split: nothing back
    ],
  };
  const ingest = createIngest(scripted(script).rpc, store, { readLive: noLive, pageSize: 1_000 });
  expect(await ingest.refresh()).toMatchObject({ gaps: [] });
  return store;
}

const one = (store: ReturnType<typeof openStore>, sql: string, ...args: string[]) =>
  store.db.query(sql).all(...args) as Record<string, unknown>[];

describe("a settled prize's return, split by its add", () => {
  test("the pot part first, Brot's part with it only when the whole add came back", () => {
    expect(splitReturned({ prize: POT, brot: BROT }, POT + BROT)).toEqual({ pot: POT, brot: BROT });
    expect(splitReturned({ prize: POT, brot: BROT }, POT)).toEqual({ pot: POT, brot: 0n });
    expect(splitReturned({ prize: POT, brot: BROT }, 0n)).toEqual({ pot: 0n, brot: 0n });
  });

  test("the campaign's row and each prize's row keep the pot part and Brot's part apart", async () => {
    const store = await ingested();
    const cols = "sponsor_prize_lamports, sponsor_brot_lamports, sponsor_prize_returned, sponsor_brot_returned";
    expect(one(store, `SELECT ${cols} FROM campaigns ORDER BY address`)).toEqual(
      [
        { address: C1, pot: POT + POT / 2n, brot: BROT + BROT / 2n, potBack: POT + POT / 2n, brotBack: BROT },
        { address: C2, pot: POT, brot: BROT, potBack: 0n, brotBack: 0n },
      ]
        .sort((a, b) => (a.address < b.address ? -1 : 1))
        .map((r) => ({
          ...{ sponsor_prize_lamports: `${r.pot}`, sponsor_brot_lamports: `${r.brot}` },
          ...{ sponsor_prize_returned: `${r.potBack}`, sponsor_brot_returned: `${r.brotBack}` },
        })),
    );
    expect(one(store, "SELECT sponsor, prize_returned, brot_returned FROM sponsor_prizes ORDER BY sponsor")).toEqual(
      [
        { sponsor: S1, prize_returned: `${POT}`, brot_returned: `${BROT}` },
        { sponsor: S2, prize_returned: `${POT / 2n}`, brot_returned: "0" },
        { sponsor: S3, prize_returned: "0", brot_returned: "0" },
      ].sort((a, b) => (a.sponsor < b.sponsor ? -1 : 1)),
    );
  });
});
