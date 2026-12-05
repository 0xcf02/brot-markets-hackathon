/**
 * Purpose: the program's steps the price-touch run takes on a surfnet, with the test kit's builders
 *          and layouts: funded throwaway wallets, the config, the team and the house opener, a house
 *          opening on a price feed, a resolution, the decoded accounts, and the checks that name what failed.
 * Version: 0.0.3 (Sprint 55's train: the team and the roles through the SDK's builders told the devnet cluster, which
 *          carry `LedgerRules`, the fifth account the devnet build requires; 0.0.2, Sprint 25: the house opener named)
 * Sprint:  03 (readers and resolution): the Surfpool run of the price reader; 25; 55
 */
import { buildSetRoles, buildSetTeam } from "@brot/sdk/tx";
import { generateKeyPairSigner, type Address, type KeyPairSigner } from "@solana/kit";

import { BrotError } from "../../tests/brot/errors";
import { DEFAULT_PARAMS } from "../../tests/brot/flows";
import * as I from "../../tests/brot/instructions";
import { houseOpenIx } from "../../tests/brot/instructions-25";
import { decode, type Layout } from "../../tests/brot/layouts";
import * as P from "../../tests/brot/program";
import { CAMPAIGN, GLOBAL_CONFIG } from "../../tests/brot/structs";
import { account, send, setAccount, type Rpc, type Sent } from "./rpc";

/** A fresh keypair, made in memory and never written anywhere, holding `sol` SOL on the surfnet. */
export async function fundedSigner(rpc: Rpc, sol: bigint): Promise<KeyPairSigner> {
  const signer = await generateKeyPairSigner();
  await setAccount(rpc, signer.address, { lamports: sol * P.SOL });
  return signer;
}

const errorNames = new Map<number, string>(Object.entries(BrotError).map(([name, code]) => [code, name]));

/** `NotResolvableYet (6072)`, or the raw error when it is not one of the program's codes. */
export function describeFailure(sent: Sent): string {
  if (sent.ok) return "success";
  if (sent.code !== null) return `${errorNames.get(sent.code) ?? "custom"} (${sent.code})`;
  return JSON.stringify(sent.err);
}

/** Throws with the step, the error and the program's logs unless the transaction succeeded. */
export function expectOk(sent: Sent, step: string): Sent {
  if (!sent.ok) throw new Error(`${step}: expected success, got ${describeFailure(sent)}\n${sent.logs.join("\n")}`);
  return sent;
}

/** Throws unless `actual` equals `expected` (compared as strings, so bigint, number and address mix). */
export function expectEqual(label: string, actual: unknown, expected: unknown) {
  if (String(actual) !== String(expected)) throw new Error(`${label}: expected ${expected}, got ${actual}`);
}

export function expectThat(holds: boolean, message: string) {
  if (!holds) throw new Error(message);
}

async function decoded(rpc: Rpc, address: Address, layout: Layout) {
  const found = await account(rpc, address);
  if (!found) throw new Error(`${address} does not exist on the surfnet`);
  return decode(layout, found.data);
}
export const readConfig = async (rpc: Rpc) => decoded(rpc, await P.configPda(), GLOBAL_CONFIG);
export const readCampaign = (rpc: Rpc, campaign: Address) => decoded(rpc, campaign, CAMPAIGN);

/**
 * `admin_initialize_config` signed by the upgrade authority with the founder's parameters
 * (tests/brot/flows.ts), then `admin_set_team` with one team key and `admin_set_roles` with a house opener
 * (Sprint 25), a key that is not on the team, so the team key may judge the house's campaigns (no team key judges
 * one it opened). Returns the admin, the team key and the house opener.
 */
export async function configureProgram(rpc: Rpc, authority: KeyPairSigner) {
  const admin = await generateKeyPairSigner();
  const feeRecipient = await generateKeyPairSigner();
  const init = await I.initializeConfigIx({
    authority,
    admin: admin.address,
    feeRecipient: feeRecipient.address,
    params: DEFAULT_PARAMS,
  });
  expectOk(await send(rpc, authority, [init]), "admin_initialize_config");
  const teamKey = await fundedSigner(rpc, 1n);
  // The devnet build requires `LedgerRules` after these instructions' four accounts (Sprint 55): the SDK's builders,
  // told the cluster, carry it; the kit's raw builders do not, and its `send` that adds it is not this one.
  const team = await buildSetTeam({ admin, team: [teamKey.address], cluster: "devnet" });
  expectOk(await send(rpc, authority, [team]), "admin_set_team");
  const opener = await fundedSigner(rpc, 1n);
  const roles = {
    creditsAuthority: P.SYSTEM_PROGRAM_ID,
    houseOpener: opener.address,
    voucherAuthority: P.SYSTEM_PROGRAM_ID,
  };
  expectOk(await send(rpc, authority, [await buildSetRoles({ admin, roles, cluster: "devnet" })]), "admin_set_roles");
  return { admin, teamKey, opener };
}

/** A random campaign id, as real clients draw it (T17). */
export function randomId(): bigint {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return new DataView(bytes.buffer).getBigUint64(0, true);
}

/**
 * `house_open_campaign` by the house opener (Sprint 25; until then a team key's free `user_open_campaign`): nothing
 * paid, the SOL/USD slot still read for the minimum entry. The metric slot is the sponsored account of `feedId`,
 * derived by the kit as the program does.
 */
export async function openHousePriceCampaign(
  rpc: Rpc,
  payer: KeyPairSigner,
  opener: KeyPairSigner,
  a: { feedId: Uint8Array; direction: number; target: bigint; deadlineAt: bigint },
) {
  const config = await readConfig(rpc);
  const args: I.OpenArgs = {
    id: randomId(),
    kind: P.ReaderKind.PriceTouch,
    direction: a.direction,
    feedId: a.feedId,
    target: a.target,
    deadlineAt: a.deadlineAt,
    maxLamports: 0n,
    expectedParamsVersion: Number(config.params_version),
  };
  const sent = await send(rpc, payer, [await houseOpenIx(opener, args)]);
  return { sent, args, campaign: await P.campaignPda(args.id) };
}

/** `resolve_campaign` with the metric account and the account offered as the YES proof. */
export const resolveCampaign = (rpc: Rpc, payer: KeyPairSigner, campaign: Address, metric: Address, proof: Address) =>
  send(rpc, payer, [I.resolveCampaignIx(campaign, metric, proof)]);
