# Brot Markets open API: examples with `@brot/sdk`

> **Written, not published** (Sprint 38): see [README.md](README.md). `@brot/sdk` lives in this repository
> (`packages/sdk`) and is not yet published as a package; these examples import it as the repository's own code does.
> They run in `services/api/tests/keyed-example.test.ts` against a stubbed chain.

TypeScript with `@solana/kit` 8.4 and `@brot/sdk`. `BROT_API_KEY` holds your key; it never leaves your server.

## Reading

```ts
import { CampaignListSchema } from "@brot/sdk/schemas";

const API = "https://brot.markets/api/v1/keyed";
const headers = { authorization: `Bearer ${process.env.BROT_API_KEY}` };

const answer = await fetch(`${API}/campaigns?state=open&limit=100`, { headers });
if (!answer.ok) throw new Error(`${answer.status} ${(await answer.json()).error.code}`);
const list = CampaignListSchema.parse(await answer.json()); // the keyed list is the public list's shape
console.log(list.as_of_slot, list.campaigns.map((c) => [c.address, c.pool_yes, c.pool_no]));
console.log("used today", answer.headers.get("x-brot-quota-used"), "of", answer.headers.get("x-brot-quota-limit"));

const pools = await (await fetch(`${API}/pools?state=active`, { headers })).json();
const results = await (await fetch(`${API}/results?state=paid`, { headers })).json();
```

## Preparing a join, and signing it in your own wallet

```ts
import { summarizeMessage } from "@brot/sdk/tx";
import {
  createKeyPairSignerFromBytes,
  createSolanaRpc,
  getBase64EncodedWireTransaction,
  getBase64Encoder,
  getTransactionDecoder,
  signTransaction,
} from "@solana/kit";

// Your wallet, loaded from your own secret store. Its secret never goes to Brot: only its address does.
const wallet = await createKeyPairSignerFromBytes(mySecretKeyBytes);

const prepared = await (
  await fetch(`${API}/joins/prepare`, {
    method: "POST",
    headers: { ...headers, "content-type": "application/json" },
    body: JSON.stringify({ wallet: wallet.address, campaign, side: "yes", amount: "100000000", slippage_bps: 100 }),
  })
).json();
if (!prepared.ok) throw new Error(`not prepared: ${prepared.stage} ${prepared.refusal?.name ?? ""}`);
saveForRetry(prepared.expected_entry_total); // the retry guard: send it back as expected_entry_total on a retry

// Decode the bytes and summarise them yourself: never sign on the API's word alone.
const transaction = getTransactionDecoder().decode(getBase64Encoder().encode(prepared.transaction));
const mine = summarizeMessage(transaction.messageBytes, { signer: wallet.address });
if (!mine.trusted) throw new Error(`do not sign: ${mine.lines.join(" | ")}`);
if (mine.lamportsAtMost > myLimit) throw new Error("more than I meant to spend");

const signed = await signTransaction([wallet.keyPair], transaction);
const rpc = createSolanaRpc(myRpcUrl); // your own RPC: the API never sends a transaction
await rpc.sendTransaction(getBase64EncodedWireTransaction(signed), { encoding: "base64" }).send();
```

Send before `prepared.lifetime.last_valid_block_height`. If no answer comes back, prepare again with
`expected_entry_total` set to the saved value: if the first join landed, the new one is refused
(`EntryTotalMismatch`) instead of entering twice. Entries cannot be withdrawn.

## Handling limits

```ts
if (answer.status === 429) {
  const wait = Number(answer.headers.get("retry-after") ?? "60");
  await new Promise((done) => setTimeout(done, wait * 1_000)); // quota_exhausted: until the next UTC midnight
}
```
