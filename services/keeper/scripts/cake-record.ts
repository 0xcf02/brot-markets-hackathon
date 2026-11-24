/**
 * Purpose: the published record script (QUESTION-FORMATS-SPEC 1.0.3 section 3.4: "the record script is published so
 *          that anyone with their own Hermes key can post"): any wallet records a kind 19 Cake's due records itself,
 *          the price records with its own key to Pyth's service (K8's proof: the first update at or after the moment,
 *          posted and fully verified through Pyth's own programs, then `cake_record`) and the stake pools' values in
 *          their epochs once each pool's update ran. The same code the keeper runs (src/cake-price.ts,
 *          src/cake-pool.ts). There is no record button and no record relay [FD 2026-11-18, "sem botão, opção 1"].
 * Version: 0.1.0
 * Sprint:  47 (lane qs)
 *
 * Usage: HERMES_API_KEY=<your key> bun services/keeper/scripts/cake-record.ts --campaign <kind 19 campaign>
 *          [--keypair <wallet.json>] [--rpc <url>] [--hermes <url>] [--send]
 *        It simulates and sends nothing unless --send. The key is read from HERMES_API_KEY and never printed; the RPC
 *        and the service are printed by their origin only. The wallet pays the network fees and the rent of the
 *        posted accounts (returned to it by `reclaim_rent`; this script leaves them open for a stage-1 re-read).
 */
import { homedir } from "node:os";
import { join } from "node:path";
import { address, generateKeyPairSigner, type TransactionSigner } from "@solana/kit";
import {
  decodeCake,
  decodeCampaign,
  fetchRaw,
  readChainTime,
  rentExemptMinimum,
  rpcFor,
  type SolanaRpc,
} from "@brot/sdk/read";

import { recordPool } from "../src/cake-pool";
import { recordPricesAt } from "../src/cake-price";
import { CAKE_KIND, isPoolSource, isPriceSource, missingRecords } from "../src/cake-rules";
import { DEFAULT_HERMES_URL } from "../src/config-hermes";
import type { LandingContext } from "../src/landing";
import { hermesClient, type HermesClient } from "../src/pyth-hermes";
import { loadKeeperSigner } from "../src/signer";

export type RecordRun = {
  rpc: SolanaRpc;
  payer: TransactionSigner;
  campaign: string;
  send: boolean;
  hermes: HermesClient | null;
  /** The price path; a test without Pyth's programs injects its own. */
  recordPrices?: typeof recordPricesAt;
};

/** Records every due record of the campaign's Cake; the summary names what was due and what landed. */
export async function runRecord(o: RecordRun) {
  const raw = await fetchRaw(o.rpc, address(o.campaign));
  if (!raw) throw new Error(`no account at ${o.campaign}`);
  const campaign = decodeCampaign(raw);
  if (campaign.kind !== CAKE_KIND) throw new Error(`campaign ${o.campaign} is of kind ${campaign.kind}, not 19`);
  const cakeAt = address(campaign.metricAccount);
  const cakeRaw = await fetchRaw(o.rpc, cakeAt);
  if (!cakeRaw) throw new Error(`no Cake at ${cakeAt}`);
  const cake = decodeCake(cakeRaw);
  const chain = await readChainTime(o.rpc);
  const due = missingRecords(cake, chain.unixTimestamp, chain.epoch).filter((m) => m.window === "due");
  const landing: LandingContext = {
    rpc: o.rpc,
    payer: o.payer,
    dryRun: !o.send,
    fees: { floor: 0n, ceiling: 50_000n, maxLamports: 50_000n },
    batchMax: 10,
  };
  const summary = {
    campaign: o.campaign,
    cake: cakeAt,
    due: due.map((d) => ({ subject: d.subject, what: d.what })),
    results: [] as unknown[],
  };
  for (const what of [0, 1] as const) {
    const prices = due.filter((d) => isPriceSource(d.source) && d.what === what);
    if (prices.length === 0) continue;
    if (!o.hermes) throw new Error("price records are due: set HERMES_API_KEY (your own key to Pyth's service)");
    const deps = {
      landing,
      hermes: o.hermes,
      newSigner: () => generateKeyPairSigner(),
      treasuryId: () => crypto.getRandomValues(new Uint8Array(1))[0]!,
      rent: (n: number) => rentExemptMinimum(o.rpc, n),
    };
    const r = await (o.recordPrices ?? recordPricesAt)(deps, cakeAt, address(o.campaign), prices[0]!.at!, prices);
    summary.results.push({ what, recorded: r.recorded, refused: r.refused, unproven: r.unproven, failed: r.failed });
  }
  for (const d of due.filter((x) => isPoolSource(x.source))) {
    const r = await recordPool(landing, cakeAt, address(o.campaign), d.subject, d.what, d.pool!);
    summary.results.push({ subject: d.subject, what: d.what, pool: d.pool, ...r });
  }
  return summary;
}

if (import.meta.main) {
  const arg = (name: string) => {
    const at = process.argv.indexOf(`--${name}`);
    return at > 0 ? process.argv[at + 1] : undefined;
  };
  const campaign = arg("campaign");
  if (!campaign)
    throw new Error("usage: --campaign <kind 19 campaign> [--keypair <path>] [--rpc <url>] [--hermes <url>] [--send]");
  const rpcUrl = arg("rpc") ?? "https://api.devnet.solana.com";
  const hermesUrl = arg("hermes") ?? DEFAULT_HERMES_URL;
  const apiKey = process.env.HERMES_API_KEY?.trim() ?? "";
  const payer = await loadKeeperSigner(arg("keypair") ?? join(homedir(), ".config/solana/id.json"));
  console.log(
    JSON.stringify({
      rpc: new URL(rpcUrl).origin,
      hermes: new URL(hermesUrl).origin,
      wallet: payer.address,
      send: process.argv.includes("--send"),
    }),
  );
  const summary = await runRecord({
    rpc: rpcFor(rpcUrl),
    payer,
    campaign,
    send: process.argv.includes("--send"),
    hermes: apiKey ? hermesClient({ url: hermesUrl, apiKey }) : null,
  });
  console.log(JSON.stringify(summary, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2));
}
