/**
 * Purpose: the published record script (QUESTION-FORMATS-SPEC 1.0.3 section 3.4: "the record script is published so
 *          that anyone with their own Hermes key can post"): any wallet records a kind 19 Cake's due records itself,
 *          the price records with its own key to Pyth's service (K8's proof: the first update at or after the moment,
 *          posted and fully verified through Pyth's own programs, the encoded VAA closed whatever fails, then
 *          `cake_record`) and the stake pools' values in their epochs once each pool's update ran. The same code the
 *          keeper runs (src/cake-price.ts, src/cake-pool.ts). `--reclaim` returns the wallet's rent: its posted price
 *          accounts no open, reviewed or contested Cake needs, and its encoded VAAs. There is no record button and no
 *          record relay [FD 2026-11-18, "sem botão, opção 1"].
 * Version: 0.2.0 (Sprint 47's fix round: the moment's path, `--reclaim`, the key from a file, Pyth's hosts only)
 * Sprint:  47 (lane qs)
 *
 * Usage: bun services/keeper/scripts/cake-record.ts --campaign <kind 19 campaign> [--keypair <wallet.json>]
 *          [--rpc <url>] [--hermes <https URL on Pyth's hosts>] [--send]
 *        bun services/keeper/scripts/cake-record.ts --reclaim [--keypair <wallet.json>] [--rpc <url>] [--send]
 *        The key: `HERMES_API_KEY_FILE=<a file holding it>`, or `read -rs HERMES_API_KEY; export HERMES_API_KEY` first,
 *        so it never reaches argv or the shell's history. It is never printed; the service is printed by its origin only and the
 *        RPC by where its URL came from (`RPC_URL_FILE`, `RPC_URL` or `--rpc`: a keyed URL belongs in the file), never its host. It
 *        simulates and sends nothing unless --send.
 */
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { address, generateKeyPairSigner, type TransactionSigner } from "@solana/kit";
import {
  Status,
  decodeCake,
  decodeCampaign,
  fetchRaw,
  readChainTime,
  rentExemptMinimum,
  rpcFor,
  type SolanaRpc,
} from "@brot/sdk/read";

import { listCakes } from "../src/cake-release";
import { recordPool } from "../src/cake-pool";
import { postProofs, proofKey, recordItem } from "../src/cake-price";
import { CAKE_KIND, feedHex, isPoolSource, isPriceSource, missingRecords } from "../src/cake-rules";
import { listAllCampaigns } from "../src/campaigns";
import { hermesUrl, keyFromText } from "../src/config-hermes";
import type { LandingContext } from "../src/landing";
import { closeStrandedVaas, listPosted, needsOf, reclaim, reclaimable } from "../src/price-accounts";
import { hermesClient, type HermesClient } from "../src/pyth-hermes";
import { loadKeeperSigner } from "../src/signer";
import { rpcUrlOf } from "./race-record";
import { installRedactingHandler } from "./redact-errors";

export type RecordRun = {
  rpc: SolanaRpc;
  payer: TransactionSigner;
  campaign: string;
  send: boolean;
  hermes: HermesClient | null;
  /** The proofs' posting; a test without Pyth's programs injects its own. */
  postProofs?: typeof postProofs;
};

const landingOf = (rpc: SolanaRpc, payer: TransactionSigner, send: boolean): LandingContext => ({
  rpc,
  payer,
  dryRun: !send,
  fees: { floor: 0n, ceiling: 50_000n, maxLamports: 50_000n },
  batchMax: 10,
});

/** Records every due record of the campaign's Cake; the summary names what was due and what landed. */
export async function runRecord(o: RecordRun) {
  const raw = await fetchRaw(o.rpc, address(o.campaign));
  if (!raw) throw new Error(`no account at ${o.campaign}`);
  const campaign = decodeCampaign(raw);
  if (campaign.kind !== CAKE_KIND) throw new Error(`campaign ${o.campaign} is of kind ${campaign.kind}, not 19`);
  const cakeAt = address(campaign.metricAccount);
  const cakeRaw = await fetchRaw(o.rpc, cakeAt);
  if (!cakeRaw) throw new Error(`no Cake at ${cakeAt}`);
  const chain = await readChainTime(o.rpc);
  const due = missingRecords(decodeCake(cakeRaw), chain.unixTimestamp, chain.epoch).filter((m) => m.window === "due");
  const landing = landingOf(o.rpc, o.payer, o.send);
  const owner = address(o.campaign);
  const summary = {
    campaign: o.campaign,
    cake: cakeAt,
    due: due.map((d) => ({ subject: d.subject, what: d.what })),
    results: [] as unknown[],
  };
  for (const what of [0, 1] as const) {
    const prices = due.filter((d) => isPriceSource(d.source) && d.what === what);
    if (prices.length === 0) continue;
    if (!o.hermes) throw new Error("price records are due: set HERMES_API_KEY_FILE (or HERMES_API_KEY, read silently)");
    const deps = {
      landing,
      hermes: o.hermes,
      newSigner: () => generateKeyPairSigner(),
      treasuryId: () => crypto.getRandomValues(new Uint8Array(1))[0]!,
      rent: (n: number) => rentExemptMinimum(o.rpc, n),
    };
    const store = { updates: new Map(), proofs: new Map() };
    const at = prices[0]!.at!;
    const posted = await (o.postProofs ?? postProofs)(deps, store, at, [
      ...new Set(prices.map((p) => feedHex(p.feedId!))),
    ]);
    const recorded: number[] = [];
    for (const p of prices) {
      const proof = store.proofs.get(proofKey(feedHex(p.feedId!), at));
      const landed = proof
        ? await recordItem(landing, { cake: cakeAt, owner, subject: p.subject, what, feed: feedHex(p.feedId!) }, proof)
        : null;
      if (landed?.ok === true) recorded.push(p.subject);
    }
    summary.results.push({
      what,
      recorded,
      unproven: posted.unproven,
      failed: posted.failed,
      wouldSend: posted.wouldSend,
    });
  }
  for (const d of due.filter((x) => isPoolSource(x.source))) {
    const r = await recordPool(landing, cakeAt, owner, d.subject, d.what, d.pool!);
    summary.results.push({ subject: d.subject, what: d.what, pool: d.pool, ...r });
  }
  return summary;
}

/** The wallet's rent back: its posted price accounts no live Cake needs, and its encoded VAAs. */
export async function runReclaim(o: { rpc: SolanaRpc; payer: TransactionSigner; send: boolean }) {
  const landing = landingOf(o.rpc, o.payer, o.send);
  const chain = await readChainTime(o.rpc);
  const live = new Map((await listAllCampaigns(o.rpc)).map((c) => [String(c.address), c.campaign.status]));
  const { cakes, undecodable } = await listCakes(o.rpc);
  if (undecodable > 0)
    throw new Error(`${undecodable} Cake(s) do not decode: nothing reclaimed (any may need a proof)`);
  const keep = new Set([Status.Open, Status.InReview, Status.Contested]);
  const needed = cakes
    .filter((c) => keep.has(live.get(c.cake.owner) ?? Status.Settled))
    .flatMap((c) => needsOf(c.cake));
  const stale = reclaimable(await listPosted(o.rpc, o.payer.address), needed, chain.slot);
  const reclaimed = await reclaim({ landing }, stale);
  return {
    reclaimable: stale.length,
    reclaimed: reclaimed?.ok ?? null,
    vaasClosed: o.send ? await closeStrandedVaas(landing) : 0,
  };
}

if (import.meta.main) {
  installRedactingHandler(); // an uncaught error never prints the RPC URL, its host or its key (red team M5)
  const arg = (name: string) => {
    const at = process.argv.indexOf(`--${name}`);
    return at > 0 ? process.argv[at + 1] : undefined;
  };
  const send = process.argv.includes("--send");
  const rpcUrl = rpcUrlOf(arg("rpc"), process.env); // a file, the environment or `--rpc`: never printed, not even its host (red team M5)
  const payer = await loadKeeperSigner(arg("keypair") ?? join(homedir(), ".config/solana/id.json"));
  const rpc = rpcFor(rpcUrl.url);
  const show = (v: unknown) => console.log(JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x), 2));
  if (process.argv.includes("--reclaim")) {
    show({ rpc: rpcUrl.from, wallet: payer.address, send, ...(await runReclaim({ rpc, payer, send })) });
  } else {
    const campaign = arg("campaign");
    if (!campaign) throw new Error("usage: --campaign <kind 19 campaign> | --reclaim; see the header");
    const url = hermesUrl(arg("hermes"));
    if ("refused" in url) throw new Error(url.refused.replace("KEEPER_HERMES_URL", "--hermes"));
    const file = process.env.HERMES_API_KEY_FILE?.trim();
    const apiKey = file ? keyFromText(readFileSync(file, "utf8")) : (process.env.HERMES_API_KEY?.trim() ?? null);
    show({ rpc: rpcUrl.from, hermes: new URL(url.url).origin, wallet: payer.address, send });
    show(
      await runRecord({ rpc, payer, campaign, send, hermes: apiKey ? hermesClient({ url: url.url, apiKey }) : null }),
    );
  }
}
