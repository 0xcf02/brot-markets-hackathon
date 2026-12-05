/**
 * Purpose: records, read-only, the regression proof's fixture (QUESTION-FORMATS-SPEC 1.0.2 section 15, Sprint 45):
 *          every account the v5 devnet program owns (the config, each campaign not yet closed with its vault, entries,
 *          joins, question marker, sealed fees and prizes, the fee vault), the accounts their settlement reads (each
 *          campaign's metric account, its creator, rent payer and co-creator, each baker and sponsor, the fee
 *          recipient, a USDC campaign's mint and token accounts), the Clock and Rent sysvars (devnet's rent is not
 *          LiteSVM's), and the program as deployed (its ProgramData account; the ELF's length and SHA-256 recorded): each
 *          a `campaigns-v5-<address>.bin` of tests/fixtures with its entry in index.json, the capture in campaigns-v5.json;
 *          tests/brot/regression-v5.test.ts reads it. Since Sprint 48 the capture before it is kept as the previous set
 *          (./capture-fixtures-campaigns-sets.ts), and the proof runs on both.
 * Version: 0.2.0 (Sprint 48: the previous set kept; 0.1.1, the fix round: each campaign's P-1 byte recorded)
 * Sprint:  45 (the regression proof), after scripts/capture-tx-v1.ts; 48
 *
 * Usage: bun scripts/capture-fixtures-campaigns.ts. Reads the public devnet RPC; CAPTURE_RPC_URL overrides it and is
 *        never printed or written (the index says "public" or "keyed"). Five calls; a lasting rate limit stops it.
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { getAddressDecoder, type Address } from "@solana/kit";

import {
  Currency,
  decodeCampaign,
  decodeEntry,
  decodeGlobalConfig,
  decodePrizeSponsor,
  decodeSealedFee,
  escrowAddress,
  feeVaultTokenAddress,
  PROGRAM_ID,
  programDataAddress,
  vaultTokenAddress,
} from "@brot/sdk/read";
import { ataAddress } from "@brot/sdk/tx";

import { elfLength, rpcCaller } from "./capture-fixtures-campaigns-io";
import { keepLatestAsPrevious, LATEST, shareIdentical } from "./capture-fixtures-campaigns-sets";

const KEYED = process.env.CAPTURE_RPC_URL !== undefined;
const RPC = process.env.CAPTURE_RPC_URL ?? "https://api.devnet.solana.com";
const OUT = join(import.meta.dir, "../tests/fixtures");
const [PREFIX, RECORD] = [LATEST.prefix, LATEST.record];
const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
const [CLOCK, RENT] = ["SysvarC1ock11111111111111111111111111111111", "SysvarRent111111111111111111111111111111111"];
const TAG: Record<number, string> = { 1: "config", 2: "campaign", 3: "entry", 5: "join", 6: "sealed-fee" };
Object.assign(TAG, { 7: "credits", 8: "question", 9: "prize-sponsor", 10: "voucher", 13: "pool-window" });

const call = rpcCaller(RPC);

type Raw = { owner: string; lamports: number | bigint; executable: boolean; data: [string, string] };
type Captured = { address: string; role: string; owner: string; lamports: string; executable: boolean; data: Buffer };
const ZERO = "11111111111111111111111111111111";

if ((await call("getGenesisHash", [])) !== DEVNET_GENESIS) throw new Error("the RPC answers for another cluster");
const owned = await call("getProgramAccounts", [
  PROGRAM_ID,
  { encoding: "base64", commitment: "finalized", withContext: true },
]);
const slot: number = owned.context.slot;
const accounts = new Map<string, Captured>();
const keep = (address: string, role: string, raw: Raw) =>
  accounts.set(address, {
    address,
    role,
    owner: raw.owner,
    lamports: String(raw.lamports),
    executable: raw.executable,
    data: Buffer.from(raw.data[0], "base64"),
  });
for (const { pubkey, account } of owned.value as { pubkey: string; account: Raw }[]) {
  const data = Buffer.from(account.data[0], "base64");
  keep(pubkey, data.length === 0 ? "vault" : (TAG[data[0]!] ?? `tag-${data[0]}`), account);
}

// What settlement reads outside the program, named by the SDK's decoders; an account that does not exist is left out.
const outside = new Map<string, string>();
const want = (address: string, role: string) => {
  if (address !== ZERO && !accounts.has(address) && !outside.has(address)) outside.set(address, role);
};
async function fetchWanted() {
  const wanted = [...outside.keys()];
  for (let i = 0; i < wanted.length; i += 100) {
    const chunk = wanted.slice(i, i + 100);
    const got = await call("getMultipleAccounts", [chunk, { encoding: "base64", commitment: "finalized" }]);
    chunk.forEach((address, j) => {
      if (got.value[j]) keep(address, outside.get(address)!, got.value[j] as Raw);
    });
  }
  outside.clear();
}
const raw = (a: Captured) => ({ owner: a.owner, data: new Uint8Array(a.data) });
const campaigns = [...accounts.values()].filter((a) => a.role === "campaign");
/** Each campaign's payees (creator, rent payer, co-creator, bakers, sponsors), for a USDC campaign's token accounts. */
const payees = new Map<string, string[]>();
const payee = (campaign: string, address: string) => payees.set(campaign, [...(payees.get(campaign) ?? []), address]);
for (const a of campaigns) {
  const c = decodeCampaign(raw(a));
  want(c.metricAccount, "metric");
  for (const [who, role] of [
    [c.creator, "creator"],
    [c.rentPayer, "rent-payer"],
    [c.coCreator, "co-creator"],
  ]) {
    want(who, role);
    if (who !== ZERO) payee(a.address, who);
  }
  if (c.currency === Currency.Usdc) want(await vaultTokenAddress(a.address as Address), "vault-token");
}
for (const a of accounts.values()) {
  const [campaign, who, role] =
    a.role === "entry"
      ? [decodeEntry(raw(a)).campaign, decodeEntry(raw(a)).baker, "baker"]
      : a.role === "sealed-fee"
        ? [decodeSealedFee(raw(a)).campaign, decodeSealedFee(raw(a)).sponsor, "sponsor"]
        : a.role === "prize-sponsor"
          ? [decodePrizeSponsor(raw(a)).campaign, decodePrizeSponsor(raw(a)).sponsor, "sponsor"]
          : [null, null, ""];
  if (campaign && who) {
    want(who, role);
    payee(campaign, who);
  }
  if (a.role === "sealed-fee") want(await vaultTokenAddress(a.address as Address), "sealed-fee-token");
  if (a.role === "config") want(decodeGlobalConfig(raw(a)).feeRecipient, "fee-recipient");
}
outside.set(CLOCK, "clock").set(RENT, "rent");
await fetchWanted();
// A USDC campaign's mint (its token vault's), the fee vault's token account for it, each payee's ATA and escrow.
for (const a of campaigns) {
  const vaultToken = accounts.get(await vaultTokenAddress(a.address as Address));
  if (!vaultToken) continue;
  const mint = getAddressDecoder().decode(vaultToken.data.subarray(0, 32));
  want(mint, "mint");
  want(await feeVaultTokenAddress(mint), "fee-vault-token");
  for (const who of payees.get(a.address) ?? []) {
    want(await ataAddress(who as Address, mint), "payee-ata");
    want(await escrowAddress(a.address as Address, who as Address, mint), "escrow");
  }
}
await fetchWanted();
const programData = await programDataAddress();
const pd = await call("getAccountInfo", [programData, { encoding: "base64", commitment: "finalized" }]);
keep(programData, "program-data", pd.value as Raw);
const pdData = accounts.get(programData)!.data;
const elfAll = pdData.subarray(45);
const elf = elfAll.subarray(0, elfLength(elfAll));
if (elfAll.subarray(elf.length).some((byte) => byte !== 0)) throw new Error("bytes after the ELF are not zero");

// Each account a `.bin` of tests/fixtures beside the others, its entry in their index.json (tests/fixtures.test.ts
// checks both); this capture's own record in campaigns-v5.json. The last capture becomes the previous set (Sprint 48).
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const shared = JSON.parse(readFileSync(join(OUT, "index.json"), "utf8"));
keepLatestAsPrevious(OUT, shared);
const index: Record<string, unknown> = {};
for (const a of [...accounts.values()].sort((x, y) => x.address.localeCompare(y.address))) {
  writeFileSync(join(OUT, `${PREFIX}${a.address}.bin`), a.data);
  const { address, role, owner, lamports, executable, data } = a;
  index[address] = { role, owner, lamports, executable, length: data.length, sha256: sha(data) };
  const note = `Sprint 45's regression proof: ${role} (scripts/capture-fixtures-campaigns.ts)`;
  const entry = { address, owner, length: data.length, sha256: sha(data), slot, note };
  shared[`${PREFIX}${address}`] = { ...entry, cluster: "devnet" };
}
// A previous file the new capture holds byte for byte is kept once, under the new name.
shareIdentical(OUT, shared);
// The other fixtures keep their order; this capture's entries follow them, sorted by address.
writeFileSync(join(OUT, "index.json"), `${JSON.stringify(shared, null, 2)}\n`);
const clock = accounts.get(CLOCK)!.data;
const statuses = campaigns.map((a) => {
  const c = decodeCampaign(raw(a));
  const { kind, status, currency } = c;
  // P-1's byte (offset 765), recorded so a re-run checks it whatever the deployed program is.
  return { address: a.address, kind, status, currency, deadline: String(c.deadlineAt), p1Byte: a.data[765] };
});
const record = {
  capturedAt: new Date().toISOString(),
  cluster: "devnet",
  rpc: KEYED ? "keyed" : "public",
  slot,
  clock: { slot: String(clock.readBigUInt64LE(0)), unixTimestamp: String(clock.readBigInt64LE(32)) },
  program: { id: PROGRAM_ID, programData, programDataSha256: sha(pdData), programDataLength: pdData.length },
  deployed: { slot: String(pdData.readBigUInt64LE(4)), sha256: sha(elf), length: elf.length },
  campaigns: statuses,
  accounts: index,
};
writeFileSync(join(OUT, `${RECORD}`), `${JSON.stringify(record, null, 2)}\n`);
const { deployed, program } = record;
console.log(JSON.stringify({ slot, rpc: record.rpc, campaigns: statuses, accounts: accounts.size, program, deployed }));
