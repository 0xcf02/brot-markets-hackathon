/**
 * Purpose: Sprint 24's 15-minute PriceTouch market on Surfpool's mainnet fork (V5-PROGRAM-SPEC section 5.4), and since
 *          Sprint 25 the house opening's run (spec 1.0 section 11): the house opener opens a campaign on SOL/USD's
 *          sponsored account with its deadline 15 minutes out, nothing paid, which stores the entry close and the
 *          review window the schedule computes (12 hours since 2026-11-17); a baker joins each side; a join after the entry close is refused; once
 *          the 60 s proof delay has passed a fresh price below the target records NO; the joins are tallied, a team key
 *          (not the opener) confirms, the NO baker is paid the pot, `collect_fee` moves Brot's fee and the house share to
 *          the fee vault (I12′), and the campaign closes with its question marker, its rents back to the opener
 *          (I14′). Meanwhile the account is read every 10 s on mainnet (read only, `getAccountInfo`; nothing is sent to
 *          any cluster) to measure Pyth's cadence against the 60 s proof delay and the 600 s `StaleFeed` floor.
 * Version: 0.0.2 (Sprint 25: the house opener's campaign, its share collected for Brot)
 * Sprint:  24 (core rules); 25. Run `bun run scripts/surfpool/hyper-short.ts` after `bun run build:program`, with
 *          `surfpool` on PATH (or SURFPOOL_BIN); it takes about 17 minutes. Any failed check exits 1.
 */
import { type Address, type KeyPairSigner } from "@solana/kit";

import { closeBefore, DEFAULT_SCHEDULE, decodeEntry, entryAddress, reviewWindowSecs, Side } from "@brot/sdk/read";
import * as B from "@brot/sdk/tx";

import { BrotError } from "../../tests/brot/errors";
import * as P from "../../tests/brot/program";
import * as C from "./campaign";
import { installProgram } from "./install";
import * as M from "./pyth-model";
import { account, clock, connect, send, type Rpc } from "./rpc";
import { startSurfnet, type Surfnet } from "./surfnet";

const SOL_USD = P.SOL_USD_ACCOUNT;
/** The shortest campaign (900 s) and the seconds its opening may take to land. */
const DURATION = 900n;
const LANDING = 10n;
const ENTRY = P.SOL / 2n;
const FIRST_JOIN = { minReturnBps: 0, expectedEntryTotal: 0n, joinIndex: 0 };
const say = (step: string, message: string) => console.log(`[${step}] ${message}`);
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const sol = (lamports: bigint) => `${lamports / P.SOL}.${(lamports % P.SOL).toString().padStart(9, "0")} SOL`;

/**
 * The mainnet RPC the account is read on: `SURFPOOL_DATASOURCE_RPC_URL` when set (it may carry a key, so it is never
 * printed), else Solana's public mainnet endpoint.
 */
const MAINNET = process.env.SURFPOOL_DATASOURCE_RPC_URL ?? "https://api.mainnet-beta.solana.com";

/** Pyth's own writes of the account on mainnet, read every 10 s (read only) until the fork's clock passes `until`. */
async function cadence(s: Surfnet, until: bigint) {
  const source = connect(MAINNET);
  const seen: bigint[] = [];
  let reads = 0;
  while ((await clock(s.rpc)).unixTimestamp <= until) {
    reads += 1;
    const update = await M.readPriceUpdate(source, SOL_USD).catch(() => null);
    if (update && seen.at(-1) !== update.publishTime) seen.push(update.publishTime);
    await sleep(10_000);
  }
  const gaps = seen.slice(1).map((t, i) => t - seen[i]);
  const max = gaps.reduce((a, b) => (b > a ? b : a), 0n);
  const mean = gaps.length ? gaps.reduce((a, b) => a + b, 0n) / BigInt(gaps.length) : 0n;
  return { reads, writes: seen.length, max, mean };
}

const joinIx = (baker: KeyPairSigner, campaign: Address, side: Side) =>
  B.buildJoinCampaign({ baker, campaign, metricAccount: SOL_USD, side, amount: ENTRY, ...FIRST_JOIN });

/** What `baker` gains from its `settle_entry`, less its Entry's rent. */
async function paid(rpc: Rpc, payer: KeyPairSigner, campaign: Address, baker: Address) {
  const entry = (await account(rpc, await entryAddress(campaign, baker)))!;
  const before = (await account(rpc, baker))!.lamports;
  C.expectOk(await send(rpc, payer, [await B.buildSettleEntry({ campaign, baker })]), "settle_entry");
  return (await account(rpc, baker))!.lamports - before - entry.lamports;
}

async function run(s: Surfnet) {
  const { rpc } = s;
  say("surfpool", `${s.version} (sha256 ${s.binarySha256}), fork of ${s.datasource}, ${rpc.url}`);
  const authority = await C.fundedSigner(rpc, 10n);
  const installed = await installProgram(rpc, authority.address);
  say("program", `${P.PROGRAM_ID} installed: ${installed.bytes} bytes, sha256 ${installed.sha256}`);
  const { teamKey, opener } = await C.configureProgram(rpc, authority);
  await M.adoptModelForUpgradedReceiver(rpc);

  // A fresh SOL/USD price for the opening (it reads SOL/USD for the minimum entry too), 0.05% wide.
  const forked = await M.readPriceUpdate(rpc, SOL_USD);
  const p0 = forked.price;
  const conf = p0 / 2_000n > 0n ? p0 / 2_000n : 1n;
  await M.stampPrice(rpc, { label: "fresh for the opening", address: SOL_USD, price: p0, conf, fetchBeforeUse: true });

  // The 15-minute market: SOL/USD 5% above the price, by the house opener, free (`house_open_campaign`).
  const target = (p0 * 105n) / 100n;
  const deadlineAt = (await clock(rpc)).unixTimestamp + DURATION + LANDING;
  const terms = { feedId: P.SOL_USD_FEED_ID, direction: P.Direction.Above, target, deadlineAt };
  const opened = await C.openHousePriceCampaign(rpc, authority, opener, terms);
  C.expectOk(opened.sent, "house_open_campaign");
  const { campaign } = opened;
  const stored = await C.readCampaign(rpc, campaign);
  const [opensAt, closeAt] = [stored.opens_at as bigint, stored.entries_close_at as bigint];
  const duration = deadlineAt - opensAt;
  C.expectThat(duration >= DURATION, `the campaign lasts ${duration} s, under 15 minutes`);
  C.expectEqual("entries_close_at", closeAt, deadlineAt - closeBefore(duration, DEFAULT_SCHEDULE));
  const window = reviewWindowSecs(opensAt, deadlineAt, DEFAULT_SCHEDULE);
  C.expectEqual("review_window_secs", stored.review_window_secs, window);
  say("open", `${campaign}: ${duration} s; entries close ${deadlineAt - closeAt} s before; review ${window} s`);

  // A baker on each side while entries are open, at a price still fresh.
  await M.stampPrice(rpc, { label: "fresh for the joins", address: SOL_USD, price: p0, conf });
  const [yes, no, late] = [await C.fundedSigner(rpc, 2n), await C.fundedSigner(rpc, 2n), await C.fundedSigner(rpc, 2n)];
  C.expectOk(await send(rpc, yes, [await joinIx(yes, campaign, Side.Yes)]), "join YES");
  C.expectOk(await send(rpc, no, [await joinIx(no, campaign, Side.No)]), "join NO");
  say("join", `${sol(ENTRY)} on YES and on NO`);

  // Pyth's cadence on mainnet while the fork's clock runs to the entry close, then to the deadline and its 60 s.
  const before = await cadence(s, closeAt + 1n);
  await M.stampPrice(rpc, { label: "fresh after the entry close", address: SOL_USD, price: p0, conf });
  const closed = await send(rpc, late, [await joinIx(late, campaign, Side.Yes)]);
  C.expectThat(closed.code === BrotError.EntriesClosed, `a join after the entry close: ${C.describeFailure(closed)}`);
  say("close", `a join after entries_close_at is refused: ${C.describeFailure(closed)}`);
  const after = await cadence(s, deadlineAt + P.PROOF_DELAY_SECONDS + 1n);
  const reads = before.reads + after.reads;
  const writes = before.writes + after.writes;
  const max = before.max > after.max ? before.max : after.max;
  say("cadence", `${reads} reads, ${writes} distinct publish times; longest gap ${max} s (mean ${after.mean} s)`);
  C.expectThat(writes > 1, "the datasource showed no new SOL/USD publish time in 15 minutes");
  const proof = max <= P.PROOF_DELAY_SECONDS ? "within" : "beyond";
  const stale = max < P.STALE_FEED_MIN_SECONDS ? "under" : "AT OR OVER";
  say("cadence", `longest gap ${proof} the ${P.PROOF_DELAY_SECONDS} s proof delay, ${stale} the 600 s StaleFeed floor`);

  // NO: a price below the target published after the deadline and its proof delay.
  await M.stampPrice(rpc, { label: "after the deadline, below the target", address: SOL_USD, price: p0, conf });
  C.expectOk(await C.resolveCampaign(rpc, authority, campaign, SOL_USD, SOL_USD), "resolve_campaign");
  const resolved = await C.readCampaign(rpc, campaign);
  C.expectEqual("outcome", resolved.outcome, P.Outcome.No);
  C.expectEqual("review_ends_at", resolved.review_ends_at, (resolved.resolved_at as bigint) + BigInt(window));
  say("no", `NO recorded at ${resolved.resolved_at}, in review until ${resolved.review_ends_at}`);

  // The joins tallied, the team's confirmation, the payouts, then the close with the question marker.
  for (const baker of [yes, no]) {
    const entry = decodeEntry((await account(rpc, await entryAddress(campaign, baker.address)))!);
    const range = { campaign, baker: baker.address, from: entry.joinsTallied, to: entry.joinCount };
    C.expectOk(await send(rpc, authority, [await B.buildTallyLateJoins(range)]), "tally_late_joins");
  }
  const confirm = await B.buildTeamConfirmResult({ teamMember: teamKey, campaign });
  C.expectOk(await send(rpc, authority, [confirm]), "team_confirm_result");
  const final = await C.readCampaign(rpc, campaign);
  C.expectEqual("NO baker's payout", await paid(rpc, authority, campaign, no.address), final.distributable);
  C.expectEqual("YES baker's payout", await paid(rpc, authority, campaign, yes.address), 0n);
  say("paid", `the NO baker was paid ${sol(final.distributable as bigint)}; the YES baker nothing`);
  // A house campaign's share is Brot's (I12′): `collect_fee` moves it to the fee vault with the fee and marks it
  // settled. Then the prize (none) and the close, its rents back to the house opener (I14′).
  const [creator, rentPayer] = [final.creator as Address, final.rent_payer as Address];
  C.expectEqual("creator", creator, opener.address);
  C.expectEqual("rent_payer", rentPayer, opener.address);
  const share = final.creator_share as bigint;
  C.expectThat(share > 0n, "a split house campaign computes its share at house_share_bps");
  const feeVault = await P.feeVaultPda();
  const vaultBefore = (await account(rpc, feeVault))!.lamports;
  C.expectOk(await send(rpc, authority, [await B.buildCollectFee({ campaign })]), "collect_fee");
  const kept = (final.fee_total as bigint) - (final.creator_share_from_fee as bigint);
  C.expectEqual("fee vault growth", (await account(rpc, feeVault))!.lamports - vaultBefore, kept + share);
  say("collect", `Brot's fee ${sol(kept)} and the house share ${sol(share)} to the fee vault`);
  const openerBefore = (await account(rpc, opener.address))!.lamports;
  for (const ix of [
    await B.buildSettlePrize({ campaign, recipient: creator }),
    await B.buildCloseCampaign({ campaign, rentPayer, question: final.question as Address }),
  ])
    C.expectOk(await send(rpc, authority, [ix]), "settlement");
  C.expectThat(
    (await account(rpc, opener.address))!.lamports > openerBefore,
    "the rents did not go back to the opener",
  );
  const gone = [campaign, final.question as Address].map(async (a) => (await account(rpc, a)) === null);
  C.expectThat((await Promise.all(gone)).every(Boolean), "the campaign or its question marker is still open");
  say("closed", `the campaign and its question marker ${final.question} are closed`);
}

const surfnet = await startSurfnet().catch((error: Error) => {
  console.error(`[fail] ${error.message}`);
  process.exit(1);
});
try {
  await run(surfnet);
  say("pass", "a 15-minute PriceTouch market opened, resolved, paid and closed on Surfpool's mainnet fork");
  surfnet.stop();
  process.exit(0);
} catch (error) {
  console.error(`[fail] ${error instanceof Error ? error.message : String(error)}`);
  const tail = surfnet.log().trim();
  if (tail) console.error(`--- surfpool output (tail) ---\n${tail}`);
  surfnet.stop();
  process.exit(1);
}
