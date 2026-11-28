/**
 * Purpose: records, read-only, the fixtures of the keeper's Cake duties (services/keeper/tests/fixtures/cake-tx/):
 *          a devnet poster's whole Pyth sequence on the upgraded generation (the encoded VAA created, initialized,
 *          written and verified in one transaction; a receiver `post_update`; `close_encoded_vaa` and
 *          `reclaim_rent`), found from one encoded VAA account's history; and a devnet SPL stake pool's permissionless
 *          update (`UpdateValidatorListBalance`, `UpdateStakePoolBalance` with `CleanupRemovedValidatorEntries`), with
 *          the pool and its validator list as `getAccountInfo` returns them. Each file is the RPC's answer as received;
 *          index.json records the cluster, the RPC's origin (never a key), the time and each file's SHA-256.
 * Version: 0.1.0
 * Sprint:  47 (lane qs: the Cake's records and the pools' update)
 *
 * Usage: bun services/keeper/scripts/capture-cake-tx.ts [--vaa <encoded VAA account>] [--pool <stake pool>]
 *        CAPTURE_RPC_URL overrides the public devnet RPC. Reads only; sends nothing.
 */
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { installRedactingHandler } from "./redact-errors";

installRedactingHandler(); // an uncaught error never prints the RPC URL (red team M5)
const RPC = process.env.CAPTURE_RPC_URL ?? "https://api.devnet.solana.com";
const OUT = join(import.meta.dir, "../tests/fixtures/cake-tx");
const arg = (name: string, fallback: string) => {
  const at = process.argv.indexOf(`--${name}`);
  return at > 0 ? process.argv[at + 1]! : fallback;
};
const VAA = arg("vaa", "3Ls1bg6YafMapNLwZMmNn63sEAiwWYjskJqyaddMsBTZ");
const POOL = arg("pool", "azFVdHtAJN8BX3sbGAYkXvtdjdrT5U6rj9rovvUFos9");
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

let id = 0;
/** One JSON-RPC call, retried on a rate limit; returns the raw text and the parsed result. */
async function call(method: string, params: unknown[]): Promise<{ text: string; result: any }> {
  for (let attempt = 0; attempt < 7; attempt++) {
    const body = JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params });
    const response = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body });
    if (response.status === 429) {
      await sleep(2_000 * 2 ** attempt);
      continue;
    }
    const text = await response.text();
    const json = JSON.parse(text);
    if (json.error) throw new Error(`${method}: ${JSON.stringify(json.error)}`);
    return { text, result: json.result };
  }
  throw new Error(`${method}: rate limited`);
}

const files: Record<string, string> = {};
function save(name: string, text: string) {
  writeFileSync(join(OUT, name), text);
  files[name] = createHash("sha256").update(text).digest("hex");
}

const TX = { encoding: "json", maxSupportedTransactionVersion: 1, commitment: "confirmed" };
const logsOf = (tx: any): string[] => tx?.meta?.logMessages ?? [];

/** The newest transaction of `address`'s history whose logs name every one of `names`, saved as `<label>.json`. */
async function findAndSave(address: string, names: string[], label: string, limit = 25): Promise<string> {
  const { result: signatures } = await call("getSignaturesForAddress", [address, { limit }]);
  for (const s of signatures as { signature: string; err: unknown }[]) {
    if (s.err) continue;
    const tx = await call("getTransaction", [s.signature, TX]);
    const logs = logsOf(tx.result);
    if (names.every((n) => logs.some((l) => l.endsWith(`Instruction: ${n}`)))) {
      save(`${label}.json`, tx.text);
      return s.signature;
    }
  }
  throw new Error(`no transaction of ${address} names ${names.join(", ")}`);
}

mkdirSync(OUT, { recursive: true });
const signatures = {
  vaaPost: await findAndSave(VAA, ["InitEncodedVaa", "WriteEncodedVaa", "VerifyEncodedVaaV1"], "vaa-post"),
  // The poster's last transaction: one more `post_update`, then `close_encoded_vaa` and `reclaim_rent`.
  close: await findAndSave(VAA, ["PostUpdate", "CloseEncodedVaa", "ReclaimRent"], "close"),
  poolList: await findAndSave(POOL, ["UpdateValidatorListBalance"], "pool-list"),
  poolBalance: await findAndSave(POOL, ["UpdateStakePoolBalance", "CleanupRemovedValidatorEntries"], "pool-balance"),
};
const pool = await call("getAccountInfo", [POOL, { encoding: "base64", commitment: "confirmed" }]);
save("pool.json", pool.text);
const poolData = Buffer.from(pool.result.value.data[0], "base64");
// Borsh StakePool: account_type (1), manager, staker, stake_deposit_authority (3 × 32), withdraw bump (1), then the
// validator list.
const validatorList = poolData.subarray(1 + 96 + 1, 1 + 96 + 1 + 32);
const bs58 = (bytes: Uint8Array) => {
  const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let n = BigInt(`0x${Buffer.from(bytes).toString("hex")}`);
  let out = "";
  while (n > 0n) {
    out = alphabet[Number(n % 58n)] + out;
    n /= 58n;
  }
  for (const b of bytes) if (b === 0) out = `1${out}`;
  return out;
};
const listAddress = bs58(validatorList);
save(
  "validator-list.json",
  (await call("getAccountInfo", [listAddress, { encoding: "base64", commitment: "confirmed" }])).text,
);
const index = {
  capturedAt: new Date().toISOString(),
  cluster: "devnet",
  rpcOrigin: new URL(RPC).origin,
  encodedVaa: VAA,
  pool: POOL,
  validatorList: listAddress,
  signatures,
  sha256: files,
};
writeFileSync(join(OUT, "index.json"), `${JSON.stringify(index, null, 2)}\n`);
console.log(JSON.stringify({ ...signatures, validatorList: listAddress }));
