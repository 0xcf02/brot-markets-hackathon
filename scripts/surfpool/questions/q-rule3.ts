/**
 * Purpose: rule 3 on the surfnet (Sprint 57, `checks::role_keys_cannot_join`; Ronaldo's words of 2026-12-05, "Papéis, seeder incluso"): on
 *          a live campaign every key class the build has is refused a JOIN with its own error (6403 to 6408) and nothing moves: the
 *          admin, a pending admin (named by `admin_transfer_admin`), each team key, the credits authority, the house opener and the
 *          voucher authority; a plain wallet and the fee recipient (NOT a refused class: that scope is Ronaldo's) join the same
 *          campaign. In SOL the same classes try a Fornada TICKET (SOL only) over three house legs and are refused the same way,
 *          while a plain wallet buys one. It settles nothing, so the summary counts it as "refusal checked". Run `r3`, in the mainnet
 *          group (`--all --binary mainnet`) and the devnet groups; the LiteSVM references are role-keys.test.ts and
 *          role-keys-fornada.test.ts. The seeder's, the sponsor's and the voucher's joins and the pots' joins are those tests' alone.
 * Version: 0.1.1 (Sprint 58, lane qw: tracked price feeds are per world; 0.1.0)
 * Sprint:  57 (the train, part A item 2; the TODOs of q-house.ts and q-counters.ts); 58
 */
import type { Address, KeyPairSigner } from "@solana/kit";

import { decodeFornada, ReaderKind } from "@brot/sdk/read";
import * as B from "@brot/sdk/tx";

import * as P from "../../../tests/brot/program";
import { account, expectOk, expectRefusal, send } from "../../validator/rpc";
import { readConfigOf } from "../switches-world";
import { units, writeAta } from "../usdc-world";
import { newCx, openKind, joinOne, type Cx } from "./campaign-flow";
import { BUDGET } from "./facts";
import { feedOf, fresh, LIVE, sponsoredOf, track } from "./prices";
import type { Scenario } from "./scenarios";
import { binary, check, nowOf, say, switchOn, wallet, USD, type QWorld } from "./world";

const HOUSE = 32;
const FORNADA = 1_024;
type Class = { name: string; key: KeyPairSigner; error: string };
const onGrid = (at: bigint) => at - (at % 300n);

/** A price question on `symbol`, 2% above its capture, due in a week: the campaign a join or a leg is made of. */
async function ask(w: QWorld, symbol: string) {
  track(w, symbol);
  await fresh(w);
  const target = (LIVE[symbol]! * 102n) / 100n;
  const feedId = Uint8Array.from(Buffer.from(feedOf(symbol).hex, "hex"));
  const deadlineAt = onGrid((await nowOf(w)) + 7n * 86_400n);
  return { kind: ReaderKind.PriceTouch, metric: await sponsoredOf(symbol), target, deadlineAt, feedId };
}

/** The six classes the build has, each holding SOL (and USDC when `usdc`); the pending admin is a fresh wallet named by the admin. */
async function classes(w: QWorld, usdc: boolean): Promise<Class[]> {
  const pending = await wallet(w, 100n);
  const cluster = binary();
  expectOk(
    await send(w.rpc, w.admin, [await B.buildTransferAdmin({ admin: w.admin, newAdmin: pending.address, cluster })]),
    "admin_transfer_admin",
  );
  const list: Class[] = [
    { name: "admin", key: w.admin, error: "AdminCannotJoin" },
    { name: "pending admin", key: pending, error: "PendingAdminCannotJoin" },
    { name: "team key", key: w.team, error: "TeamKeyCannotJoin" },
    { name: "second team key", key: w.team2, error: "TeamKeyCannotJoin" },
    { name: "credits authority", key: w.creditsAuthority, error: "CreditsAuthorityCannotJoin" },
    { name: "house opener", key: w.houseOpener, error: "HouseOpenerCannotJoin" },
    { name: "voucher authority", key: w.voucherAuthority, error: "VoucherAuthorityCannotJoin" },
  ];
  if (usdc) for (const { key } of list) await writeAta(w, key.address, 10_000n * USD);
  return list;
}

/** The user join of `key` on `campaign`, as the SDK builds it (a join of one SOL, or US$50 in USDC). */
async function tryJoin(cx: Cx, key: KeyPairSigner, campaign: Address, metric: Address) {
  const ix = await B.buildJoinCampaign({
    ...{ baker: key, campaign, metricAccount: metric, side: P.Side.Yes, amount: cx.usdc ? 50n * USD : P.SOL },
    ...{ minReturnBps: 0, expectedEntryTotal: 0n, joinIndex: 0, usdc: cx.usdc ? { mint: cx.w.mint } : undefined },
  });
  return send(cx.w.rpc, key, [BUDGET, ix]);
}

/** What a refused join must leave alone: the campaign's bytes, the key's own USDC and the entry account (it must not exist). */
async function stateOf(cx: Cx, key: Address, campaign: Address) {
  const { w } = cx;
  const bytes = Buffer.from((await account(w.rpc, campaign))!.data).toString("hex");
  const mine = cx.usdc ? await units(w, await B.ataAddress(key, w.mint)) : 0n;
  const entry = await account(w.rpc, await P.entryPda(campaign, key));
  return { bytes, mine, entry: entry === null };
}

async function joins(cx: Cx, list: Class[]) {
  const { w } = cx;
  const open = await openKind(cx, await ask(w, "BTC"), "rule 3");
  expectOk(await open.send(), "rule 3: the opening");
  const metric = (await ask(w, "BTC")).metric;
  for (const { name, key, error } of list) {
    const before = await stateOf(cx, key.address, open.campaign);
    expectRefusal(await tryJoin(cx, key, open.campaign, metric), error, `${name}: a user join`);
    const after = await stateOf(cx, key.address, open.campaign);
    check(
      after.bytes === before.bytes && after.mine === before.mine && after.entry === before.entry,
      `${name}: refused ${error}, nothing moved, no entry made`,
    );
  }
  // The controls: a plain wallet joins, and so does the fee recipient (not a refused class, [FD 2026-12-05]).
  const plain = await wallet(w, 5n, cx.usdc ? 200n * USD : undefined);
  expectOk(await joinOne(cx, plain, open.campaign, metric, P.Side.Yes, cx.usdc ? 50n * USD : P.SOL), "a plain wallet");
  if (cx.usdc) await writeAta(w, w.feeRecipient.address, 200n * USD);
  expectOk(
    await joinOne(cx, w.feeRecipient, open.campaign, metric, P.Side.No, cx.usdc ? 50n * USD : P.SOL),
    "the fee recipient",
  );
  say("ok", "a plain wallet and the fee recipient joined the campaign the role keys were refused on");
}

/** The Fornada's ticket (SOL): three house legs, a Fornada created by the house opener, every class refused, a plain wallet buys. */
async function tickets(cx: Cx, list: Class[]) {
  const { w } = cx;
  await switchOn(w, "the Fornada", { features: FORNADA | HOUSE, kinds: [ReaderKind.PriceTouch] });
  const config = await readConfigOf(w.rpc);
  const limits = { ...config.limits, houseKinds: config.limits.houseKinds | (1 << ReaderKind.PriceTouch) };
  expectOk(
    await send(w.rpc, w.admin, [await B.buildSetLimits({ admin: w.admin, limits, fornada: config.fornada })]),
    "house kinds",
  );
  const legs: { campaign: Address; metricAccount: Address }[] = [];
  for (const symbol of ["ETH", "SOL", "WIF"]) {
    const a = await ask(w, symbol);
    const o = await openKind(cx, a, `rule 3 leg ${symbol}`, { house: true });
    expectOk(await o.send(), `rule 3: the house opens the ${symbol} leg`);
    legs.push({ campaign: o.campaign, metricAccount: a.metric });
  }
  await fresh(w);
  const id = BigInt(Date.now());
  const create = await B.buildFornadaCreate({ opener: w.houseOpener, id, series: 1n, legs });
  expectOk(await send(w.rpc, w.houseOpener, [BUDGET, create]), "fornada_create");
  const fornada = await P.fornadaPda(id);
  const min = decodeFornada((await account(w.rpc, fornada))!).minStake;
  const picks = [P.Side.No, P.Side.Yes, P.Side.No];
  const buy = async (baker: KeyPairSigner) =>
    send(w.rpc, baker, [BUDGET, await B.buildFornadaBuyTicket({ baker, fornada, index: 0, picks, stake: min, legs })]);
  for (const { name, key, error } of list) {
    await fresh(w);
    const before = await account(w.rpc, fornada);
    expectRefusal(await buy(key), error, `${name}: a Fornada ticket`);
    const after = await account(w.rpc, fornada);
    check(
      Buffer.compare(Buffer.from(after!.data), Buffer.from(before!.data)) === 0,
      `${name}: ticket refused ${error}, the Fornada untouched`,
    );
  }
  const plain = await wallet(w, 50n);
  await fresh(w);
  expectOk(await buy(plain), "a plain wallet's ticket");
  check(
    decodeFornada((await account(w.rpc, fornada))!).tickets === 1,
    "the plain wallet's ticket is the Fornada's only one",
  );
}

export const rule3: Scenario = async (w, usdc) => {
  await switchOn(w, "rule 3", { features: usdc ? 256 : 0, kinds: [ReaderKind.PriceTouch] });
  const cx = await newCx(w, usdc);
  const list = await classes(w, usdc);
  await joins(cx, list);
  if (!usdc) await tickets(cx, list);
  return `${list.length} role-key classes refused on a join${usdc ? "" : " and on a Fornada ticket"}, each with its own code, nothing moved; a plain wallet and the fee recipient join`;
};

export const rule3Runs: Record<string, Scenario> = { r3: rule3 };
