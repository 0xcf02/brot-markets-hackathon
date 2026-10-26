/**
 * Purpose: the note of spec 1.0.4 section 5.8 (Sprint 27): a join valued at the last SOL/USD price its account held
 *          (PRICE_FALLBACK, bit 16 of `Join.flags`) reaches the indexer and the price ledger through the SDK's
 *          encoders and decoder as any priced join: its `usd_micros` as the program wrote it, `price_missing` 0, and
 *          the ledger takes the chain's value. Only PRICE_MISSING (`usd_micros` 0) sends a join to the price ledger.
 *          So neither needed a change for the amendment.
 * Version: 0.1.0
 * Sprint:  27 (seeders, USD at entry and vouchers)
 */
import { describe, expect, test } from "bun:test";

import { decodeEventData, EVENT_IX_TAG, EVENTS, JOIN_FLAGS, type DecodedEvent } from "@brot/sdk/read";

import * as T from "../../packages/sdk/src/idl/generated/types";
import { entryRows } from "../../services/indexer/src/project-entries";
import { PRICES } from "../../services/ledger/src/domains";
import { storePrice } from "../../services/ledger/src/prices/recorder";
import * as Val from "../../services/ledger/src/prices/valuation";
import { openDomain } from "../../services/ledger/src/store";

const SOL = 1_000_000_000n;
const AT = 1_800_000_000n;
const CAMPAIGN = "Brot1111111111111111111111111111111111111111";
const BAKER = "Baker111111111111111111111111111111111111111";
const PARAMS = Val.paramsFromConfig({ entryPriceMaxAge: 120, maxPriceConfBps: 50 });

/** An `EntryAdded` as the program writes it, through the generated encoder, then read back by the SDK's decoder. */
function joined(flags: number, usdMicros: bigint, pricePublishTime: bigint): DecodedEvent {
  const { discriminator } = EVENTS.find((e) => e.name === "EntryAdded")!;
  const payload = T.getEntryAddedEncoder().encode({
    ...{ campaign: CAMPAIGN, seq: 1n, baker: BAKER, side: 0, isFirst: true, amount: 2n * SOL },
    ...{ poolYes: 2n * SOL, poolNo: 0n, entryYes: 2n * SOL, entryNo: 0n, flags, turboAmount: 0n },
    ...{ usdMicros, pricePublishTime },
  } as never);
  const event = decodeEventData(new Uint8Array([EVENT_IX_TAG, discriminator, ...payload]));
  if (event === null) throw new Error("the SDK did not read the event back");
  return { ...event, key: {} as never, slot: 1n, blockTime: AT };
}

/** The indexer's row of that join, then the ledger's value of it (a price ledger with one tight price at `AT`). */
function valued(event: DecodedEvent) {
  const [row] = entryRows(null, [{ event, place: [1, 0, 0, 0] }], [], () => ({}));
  const prices = openDomain(":memory:", PRICES);
  storePrice(
    prices,
    { publishTime: AT, price: 14_000_000_000n, conf: 1n, exponent: -8, postedSlot: 1n, source: "chain" },
    0,
  );
  const join = {
    lamports: BigInt(row.amount as string),
    usdMicros: BigInt(row.usd_micros as string),
    priceMissing: row.price_missing === 1,
    blockTime: AT,
  };
  return { row, value: Val.valueJoin(join, prices, PARAMS) };
}

describe("a PRICE_FALLBACK join off-chain (spec 1.0.4 section 5.8)", () => {
  test("the indexer keeps its usd_micros and flags, and the ledger values it from the chain", () => {
    // US$150 a SOL, last published 20 minutes before the join: the program's fallback value, flagged.
    const { row, value } = valued(joined(JOIN_FLAGS.priceFallback, 300_000_000n, AT - 1_200n));
    expect(row).toMatchObject({ flags: 16, usd_micros: "300000000", price_publish_time: Number(AT - 1_200n) });
    expect(row.price_missing).toBe(0);
    expect(value).toEqual({ usdMicros: 300_000_000n, from: "chain" });
  });

  test("a voucher's join valued at the fallback price is the same", () => {
    const { row, value } = valued(joined(JOIN_FLAGS.voucher | JOIN_FLAGS.priceFallback, 290_000_000n, AT - 600n));
    expect([row.is_voucher, row.price_missing, row.usd_micros]).toEqual([1, 0, "290000000"]);
    expect(value).toEqual({ usdMicros: 290_000_000n, from: "chain" });
  });

  test("only PRICE_MISSING takes the price ledger's value", () => {
    const { row, value } = valued(joined(JOIN_FLAGS.priceMissing, 0n, 0n));
    expect(row.price_missing).toBe(1);
    // 2 SOL at the ledger's US$140.
    expect(value).toEqual({ usdMicros: 280_000_000n, from: "at-or-before", at: AT });
  });
});
