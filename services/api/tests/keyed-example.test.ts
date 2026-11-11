/**
 * Purpose: the documented examples run (Sprint 38; docs/api/examples.md): a bot reads the keyed campaign list and checks
 *          it with `@brot/sdk/schemas`'s `CampaignListSchema` (the keyed list is the public list's shape); it asks for a
 *          join's preparation, decodes the unsigned bytes with Kit, summarises them itself with the SDK's
 *          `summarizeMessage` (never trusting the API's summary alone: here the stub's instruction is not the
 *          program's, and the bot's own summary says so), and signs in its own key with Kit's `signTransaction`, the
 *          signature verifying over exactly the bytes the API returned. Filter: `bun test services/api -t "documented examples"`.
 * Version: 0.1.0
 * Sprint:  38 (the open API with keys, built switched off)
 */
import { describe, expect, test } from "bun:test";
import { CampaignListSchema } from "@brot/sdk/schemas";
import { summarizeMessage } from "@brot/sdk/tx";
import {
  generateKeyPairSigner,
  getBase64Encoder,
  getTransactionDecoder,
  signTransaction,
  verifySignature,
  type SignatureBytes,
} from "@solana/kit";

import { json, post, ready, TERMS } from "./keyed-join-kit";
import { fakeLedger, KEY, keyedApi } from "./keyed-kit";

describe("documented examples", () => {
  test("read, prepare, summarise yourself, sign in your own wallet", async () => {
    const bot = await generateKeyPairSigner();
    const api = keyedApi({ ledger: fakeLedger({ [KEY("a")]: 100 }).ledger, prepare: async (t) => ready(t.wallet) });
    const list = CampaignListSchema.parse(
      await (await api("/api/v1/keyed/campaigns?state=open", { key: KEY("a") })).json(),
    );
    expect(list.campaigns.map((c) => c.state)).toEqual(["open"]);

    const prepared = await json(await post(api, { ...TERMS, wallet: bot.address }));
    expect(prepared.ok).toBe(true);
    const bytes = getBase64Encoder().encode(prepared.transaction);
    const transaction = getTransactionDecoder().decode(bytes);
    expect(transaction.signatures[bot.address]).toBeNull(); // unsigned: the API holds no key
    const mine = summarizeMessage(transaction.messageBytes, { signer: bot.address });
    expect(mine.trusted).toBe(false); // the stub's instruction is not the program's: a real bot stops here
    const signed = await signTransaction([bot.keyPair], transaction);
    const signature = signed.signatures[bot.address] as SignatureBytes;
    expect(await verifySignature(bot.keyPair.publicKey, signature, transaction.messageBytes)).toBe(true);
  });
});
