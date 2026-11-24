/**
 * Purpose: where the price ledger reads SOL/USD (V5-PROGRAM-SPEC 1.0 §9.2; Sprint 31): either the sponsored Pyth account
 *          on-chain (`7Avi…HmyE`, the account every join reads), at `finalized`, through an RPC whose URL comes from the
 *          environment, decoded by the SDK's `readPriceUpdate` (the upgraded receiver as owner, the layout, full
 *          verification, the SOL/USD feed: anything else refused, by name, never stored); or Pyth's price service
 *          (Hermes), through an API key from the environment, its parsed SOL/USD price checked by a schema (the feed, a
 *          positive price), the latest or the one at a publish time. Hermes's answer is trusted as Pyth's service gives
 *          it (its signed update is not verified here), so a row says which source it came from. Neither key nor URL is
 *          ever logged, written or quoted in an error.
 * Version: 0.0.2 (RPC round 3, 2026-11-23: the chain source's row from bytes in hand, `fromAccount`; 0.0.1)
 * Sprint:  31 (the price ledger); RPC round 3
 *
 * Hermes has needed an API key since 2026-08-26; the upgraded generation's service is `pyth.dourolabs.app/hermes`,
 * with the key in the `Authorization` header (knowledge-base/tecnologia/pyth-leitor-de-preco.md §1.5). Its exact header
 * form and answer were not checked live with a key: the source is built to its documentation and tested on fakes only.
 */
import { address, getBase64Encoder } from "@solana/kit";
import { readPriceUpdate, SOL_USD_ACCOUNT, SOL_USD_FEED_HEX, type SolanaRpc } from "@brot/sdk/read";
import { z } from "zod";

export type PriceRow = {
  publishTime: bigint;
  price: bigint;
  conf: bigint;
  exponent: number;
  postedSlot: bigint | null;
  source: "chain" | "hermes";
};

export type PriceSource = {
  readonly name: "chain" | "hermes";
  latest(): Promise<PriceRow>;
  /** Round 3 (chain only): the row of the account's owner and bytes already in hand, checked as `latest` checks a read. */
  fromAccount?(held: { owner: string; data: Uint8Array }): PriceRow;
  /** The price published at `publishTime` (Hermes only); null when the source keeps no history. */
  at?(publishTime: bigint): Promise<PriceRow | null>;
};

/** A source's answer that is not a SOL/USD price, by name. */
export class PriceRefused extends Error {
  override name = "PriceRefused";
}

/** The sponsored SOL/USD account's row from its owner and bytes: the SDK's checks, then a positive price. */
function chainRow(owner: string, data: Uint8Array): PriceRow {
  const r = readPriceUpdate(owner, data, SOL_USD_FEED_HEX);
  if (r.price <= 0n) throw new PriceRefused("a price that is not positive");
  return {
    publishTime: r.publishTime,
    price: r.price,
    conf: r.conf,
    exponent: r.exponent,
    postedSlot: r.postedSlot,
    source: "chain",
  };
}

/** The sponsored SOL/USD account, read on-chain at `finalized`, or handed over from a notification (round 3). */
export function chainSource(rpc: SolanaRpc, timeoutMs = 20_000): PriceSource {
  return {
    name: "chain",
    async latest() {
      const { value } = await rpc
        .getAccountInfo(address(SOL_USD_ACCOUNT), { encoding: "base64", commitment: "finalized" })
        .send({ abortSignal: AbortSignal.timeout(timeoutMs) });
      if (!value) throw new PriceRefused("the sponsored SOL/USD account does not exist on this cluster");
      return chainRow(value.owner, new Uint8Array(getBase64Encoder().encode(value.data[0])));
    },
    fromAccount: (held) => chainRow(held.owner, held.data),
  };
}

const HermesSchema = z.object({
  parsed: z
    .array(
      z.object({
        id: z.string(),
        price: z.object({
          price: z.string().regex(/^-?\d+$/),
          conf: z.string().regex(/^\d+$/),
          expo: z.number().int(),
          publish_time: z.number().int(),
        }),
        metadata: z.object({ slot: z.number().int().nullable().optional() }).optional(),
      }),
    )
    .min(1),
});

/** Pyth's price service, through an API key from the environment (never logged). */
export function hermesSource(o: {
  url: string;
  apiKey: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}): PriceSource {
  const get = o.fetch ?? fetch;
  const base = o.url.replace(/\/+$/, "");
  async function read(path: string, allowMissing: boolean): Promise<PriceRow | null> {
    const answer = await get(`${base}${path}?ids[]=${SOL_USD_FEED_HEX}&parsed=true`, {
      headers: { accept: "application/json", authorization: `Bearer ${o.apiKey}` },
      signal: AbortSignal.timeout(o.timeoutMs ?? 20_000),
    });
    if (allowMissing && answer.status === 404) return null;
    if (!answer.ok) throw new PriceRefused(`Hermes answered ${answer.status}`);
    const parsed = HermesSchema.safeParse(await answer.json());
    if (!parsed.success) throw new PriceRefused("Hermes's answer is not a parsed price update");
    const item = parsed.data.parsed.find((p) => p.id.replace(/^0x/, "") === SOL_USD_FEED_HEX);
    if (!item) throw new PriceRefused("Hermes's answer holds no SOL/USD price");
    const price = BigInt(item.price.price);
    if (price <= 0n) throw new PriceRefused("a price that is not positive");
    const slot = item.metadata?.slot ?? null;
    return {
      ...{
        publishTime: BigInt(item.price.publish_time),
        price,
        conf: BigInt(item.price.conf),
        exponent: item.price.expo,
      },
      ...{ postedSlot: slot === null ? null : BigInt(slot), source: "hermes" as const },
    };
  }
  return {
    name: "hermes",
    latest: async () => (await read("/v2/updates/price/latest", false))!,
    at: (publishTime) => read(`/v2/updates/price/${publishTime}`, true),
  };
}
