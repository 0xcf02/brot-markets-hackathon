/**
 * Purpose: the published touch script (QUESTION-FORMATS-SPEC 1.0.5 section 6.8; Sprint 51's fix round, lane qs; the runbook
 *          `race-scan-behind` step 3): any wallet with its own key to Pyth's service records ONE touch of a race pot, the same
 *          code the keeper runs (src/race-read.ts, src/cake-price.ts, src/cake-ix.ts). It reads the whole minute `--minute`
 *          for the subject, and only if the first update at or after it reaches the subject's target (and the book is open
 *          and the minute is at or before the book's earliest) does it post the proof and record it. SIMULATES, sends nothing,
 *          unless `--yes`. Never run by the lane that wrote it (no key, no cluster).
 * Version: 0.2.0 (the delta round: the RPC URL from a file or the environment; 0.1.0)
 * Sprint:  51 (lane qs: the fix round, the delta round)
 *
 * Usage: bun services/keeper/scripts/race-record.ts --pot <race pot address> --subject <index> --minute <unix seconds, a whole minute>
 *          [--keypair <wallet.json>] [--hermes <https URL on Pyth's hosts>] [--yes]
 *        The keys: `HERMES_API_KEY_FILE=<a file holding it>`, never argv. It is never printed. The RPC URL (it may carry a
 *        key): `RPC_URL_FILE=<a file holding it>`, or `RPC_URL=<url>` in the environment; `--rpc <url>` still works for a public
 *        URL but argv is readable by other users of a shared machine, so a keyed one never goes there. No RPC URL is printed, not
 *        even its host: only where it came from. Without any, the public devnet's.
 */
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { address, generateKeyPairSigner, type TransactionSigner } from "@solana/kit";
import {
  decodeCake,
  fetchRaw,
  potCakeAddress,
  readChainTime,
  rentExemptMinimum,
  rpcFor,
  type SolanaRpc,
} from "@brot/sdk/read";

import { cakeTouchIx } from "../src/cake-ix";
import { landSteps } from "../src/cake-land";
import { postProofs, proofKey } from "../src/cake-price";
import { feedHex } from "../src/cake-rules";
import { hermesUrl, keyFromText } from "../src/config-hermes";
import { hermesClient, type HermesClient } from "../src/pyth-hermes";
import { readMinute } from "../src/race-read";
import { bookOpen, isRace, MINUTE, wantsMinute } from "../src/race-rules";
import { loadKeeperSigner } from "../src/signer";
import { installRedactingHandler } from "./redact-errors";

/** The RPC URL: a file, then the environment, then `--rpc`, then the public devnet's; `from` says which (never the URL itself). */
export function rpcUrlOf(argv: string | undefined, env: Record<string, string | undefined>) {
  const file = env.RPC_URL_FILE?.trim();
  if (file) {
    const url = readFileSync(file, "utf8").trim();
    if (!url) throw new Error("RPC_URL_FILE is empty");
    return { url, from: "RPC_URL_FILE" };
  }
  if (env.RPC_URL?.trim()) return { url: env.RPC_URL.trim(), from: "RPC_URL" };
  if (argv) return { url: argv, from: "--rpc" };
  return { url: "https://api.devnet.solana.com", from: "the public devnet" };
}

export type RaceRecordRun = {
  rpc: SolanaRpc;
  payer: TransactionSigner;
  pot: string;
  subject: number;
  minute: bigint;
  send: boolean;
  hermes: HermesClient;
  postProofs?: typeof postProofs;
};

export async function runRaceRecord(o: RaceRecordRun) {
  const cakeAt = await potCakeAddress(address(o.pot));
  const raw = await fetchRaw(o.rpc, cakeAt);
  if (!raw) throw new Error(`no Cake at ${cakeAt}`);
  const cake = decodeCake(raw);
  const now = (await readChainTime(o.rpc)).unixTimestamp;
  if (!isRace(cake)) throw new Error("this pot is not a race");
  if (!bookOpen(cake, now))
    throw new Error("the book is closed: open the contest at stage 1 instead (runbook race-scan-behind)");
  const { opensAt, deadlineAt } = cake.content;
  const at = o.minute;
  if (at % MINUTE !== 0n || at < opensAt || at > deadlineAt || (cake.infoAt > 0n && at > cake.infoAt))
    throw new Error("the minute is not a whole minute of the race at or before the book's earliest touch");
  if (!wantsMinute(cake, o.subject, at))
    throw new Error("the Cake already holds this subject's touch at or before the minute");
  const read = await readMinute(cake, [o.subject], o.hermes, at);
  if (read.unread.length > 0) throw new Error("the service's answer does not hold the subject's feed for that minute");
  if (read.hits.length === 0) return { pot: o.pot, subject: o.subject, minute: String(at), touch: false, send: o.send };
  const landing = {
    rpc: o.rpc,
    payer: o.payer,
    dryRun: !o.send,
    fees: { floor: 0n, ceiling: 50_000n, maxLamports: 50_000n },
    batchMax: 10,
  };
  const feed = feedHex(cake.subjects[o.subject]!.feedId);
  const store = { updates: new Map([[String(at), read.byFeed.get(feed)!]]), proofs: new Map() };
  const deps = {
    landing,
    hermes: o.hermes,
    newSigner: () => generateKeyPairSigner(),
    treasuryId: () => crypto.getRandomValues(new Uint8Array(1))[0]!,
    rent: (n: number) => rentExemptMinimum(o.rpc, n),
  };
  const posted = await (o.postProofs ?? postProofs)(deps, store, at, [feed]);
  const proof = store.proofs.get(proofKey(feed, at));
  const landed = proof
    ? await landSteps(landing, "cakeRecord", `touch:${cakeAt}:${at}`, [
        [await cakeTouchIx(cakeAt, address(o.pot), o.subject, at, proof)],
      ])
    : null;
  return {
    ...{ pot: o.pot, subject: o.subject, minute: String(at), touch: true, send: o.send },
    posted: { failed: posted.failed, wouldSend: posted.wouldSend },
    recorded: landed?.ok ?? null,
    refusal: landed && landed.ok === false ? landed.refusal : null,
  };
}

if (import.meta.main) {
  installRedactingHandler(); // an uncaught error never prints the RPC URL, its host or its key (red team M5)
  const arg = (name: string) => {
    const i = process.argv.indexOf(`--${name}`);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  const [pot, subject, minute] = [arg("pot"), arg("subject"), arg("minute")];
  if (!pot || subject === undefined || !minute)
    throw new Error("usage: --pot <address> --subject <n> --minute <unix>; see the header");
  const rpc = rpcUrlOf(arg("rpc"), process.env);
  const url = hermesUrl(arg("hermes"));
  if ("refused" in url) throw new Error(url.refused.replace("KEEPER_HERMES_URL", "--hermes"));
  const file = process.env.HERMES_API_KEY_FILE?.trim();
  const apiKey = file ? keyFromText(readFileSync(file, "utf8")) : null;
  if (!apiKey) throw new Error("set HERMES_API_KEY_FILE to a file holding your Pyth service key");
  const payer = await loadKeeperSigner(arg("keypair") ?? join(homedir(), ".config/solana/id.json"));
  const send = process.argv.includes("--yes");
  console.log(JSON.stringify({ rpc: rpc.from, hermes: new URL(url.url).origin, wallet: payer.address, send }));
  const result = await runRaceRecord({
    ...{ rpc: rpcFor(rpc.url), payer, pot, subject: Number(subject), minute: BigInt(minute), send },
    hermes: hermesClient({ url: url.url, apiKey }),
  });
  console.log(JSON.stringify(result, (_, x) => (typeof x === "bigint" ? x.toString() : x), 2));
}
