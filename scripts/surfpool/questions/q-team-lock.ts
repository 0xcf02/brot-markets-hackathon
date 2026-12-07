/**
 * Purpose: the team-act lock on the surfnet (Sprint 58, `checks::team_lock`; Ronaldo's words of 2026-12-06, "registrar como regra de
 *          operação agora no modelo de ameaças e colocar a trava no programa na Sprint 58."): a wallet joins a price campaign YES, the
 *          admin names it to the team afterwards (`admin_set_team`), and on that campaign its `team_confirm_result`, `team_void_campaign`
 *          and `team_open_contest` (stage 1) are each refused with `TeamKeyHoldsEntry` (6411), the campaign's and the config's bytes
 *          unchanged after each refusal. Another team key, holding no entry, then confirms the result; the campaign settles and every
 *          wallet is paid to the unit by the harness's own arithmetic (the barred key's entry settles as any other); every program
 *          account is closed. SOL and USDC, on the devnet and the mainnet binaries (the three acts are in every build). Run `tl`: it
 *          settles, so the runner counts it as passed at its golden check. The LiteSVM references are team-lock.test.ts and
 *          team-lock-shape.test.ts.
 * Version: 0.1.0
 * Sprint:  58 (the train, item 2)
 */
import type { Address, KeyPairSigner } from "@solana/kit";

import { ContestStage, Outcome, ReaderKind, Status, VoidReason } from "@brot/sdk/read";
import * as B from "@brot/sdk/tx";

import * as P from "../../../tests/brot/program";
import { account, expectOk, expectRefusal, send } from "../../validator/rpc";
import { newCx, openKind, readCampaign, record, resolve, tallyAll, joinOne, type Cx } from "./campaign-flow";
import { payAll } from "./campaign-pay";
import { feedOf, fresh, LIVE, sponsoredOf, track, writeSponsored } from "./prices";
import type { Scenario } from "./scenarios";
import { advance, binary, check, nowOf, say, switchOn, wallet, SOL, USD, type QWorld } from "./world";

const onGrid = (at: bigint) => at - (at % 300n);
const NOTE = new Uint8Array(32).fill(3);
const hex = async (w: QWorld, address: Address) => Buffer.from((await account(w.rpc, address))!.data).toString("hex");

/** Names `keys` as the whole team (`admin_set_team`, the build's own account list) and reads the config back. */
async function teamIs(w: QWorld, keys: KeyPairSigner[]) {
  const sent = await send(w.rpc, w.admin, [
    await B.buildSetTeam({ admin: w.admin, team: keys.map((k) => k.address), cluster: binary() }),
  ]);
  expectOk(sent, "admin_set_team");
}

/** Each of the barred key's three acts is refused with 6411 and neither the campaign nor the config moves. */
async function refused(w: QWorld, barred: KeyPairSigner, campaign: Address) {
  const config = await P.configPda();
  const acts = {
    team_confirm_result: () => B.buildTeamConfirmResult({ teamMember: barred, campaign: campaign }),
    team_void_campaign: () =>
      B.buildTeamVoidCampaign({
        ...{ teamMember: barred, campaign: campaign, noteHash: NOTE },
        reason: VoidReason.TeamOutsideCause,
      }),
    team_open_contest: () =>
      B.buildTeamOpenContest({ teamMember: barred, campaign: campaign, stage: ContestStage.Stage1 }),
  };
  for (const [name, build] of Object.entries(acts)) {
    const [campaignBefore, configBefore] = [await hex(w, campaign), await hex(w, config)];
    expectRefusal(await send(w.rpc, barred, [await build()]), "TeamKeyHoldsEntry", `the barred key's ${name}`);
    check(
      (await hex(w, campaign)) === campaignBefore && (await hex(w, config)) === configBefore,
      `${name}: refused TeamKeyHoldsEntry, the campaign's and the config's bytes unchanged`,
    );
  }
}

export const teamLock: Scenario = async (w, usdc) => {
  await switchOn(w, "team lock", { features: usdc ? 256 : 0, kinds: [ReaderKind.PriceTouch] });
  const cx: Cx = await newCx(w, usdc);
  track(w, "SOL");
  await fresh(w);
  const target = (LIVE.SOL! * 102n) / 100n;
  const metric = await sponsoredOf("SOL");
  const deadlineAt = onGrid((await nowOf(w)) + 7n * 86_400n);
  const feedId = Uint8Array.from(Buffer.from(feedOf("SOL").hex, "hex"));
  const open = await openKind(cx, { kind: ReaderKind.PriceTouch, metric, target, deadlineAt, feedId }, "team lock");
  expectOk(await open.send(), "team lock: the opening");
  // The barred wallet joins YES, a plain wallet NO, and only then does the admin name the first to the team (rule 3 bars a team key at the join).
  const stake = usdc ? 50n * USD : SOL;
  const [barred, other] = [
    await wallet(w, 5n, usdc ? 200n * USD : undefined),
    await wallet(w, 5n, usdc ? 200n * USD : undefined),
  ];
  expectOk(await joinOne(cx, barred, open.campaign, metric, P.Side.Yes, stake), "the barred wallet's join");
  expectOk(await joinOne(cx, other, open.campaign, metric, P.Side.No, 2n * stake), "the other wallet's join");
  record(cx, "team lock", open.campaign, [open.creator.address, barred.address, other.address]);
  await advance(w, 5n);
  await teamIs(w, [w.team, w.team2, barred]);
  const proof = await writeSponsored(w, "SOL", {
    price: target + target / 100n,
    conf: 1n,
    publishTime: await nowOf(w),
  });
  expectOk(await resolve(cx, open.campaign, metric, proof ?? undefined), "team lock: resolve_campaign");
  let c = await readCampaign(cx, open.campaign);
  check(c.status === Status.InReview && c.outcome === Outcome.Yes, "team lock: YES, in review");
  await advance(w, 61n);
  await refused(w, barred, open.campaign);
  c = await readCampaign(cx, open.campaign);
  check(c.status === Status.InReview, "after the three refusals the campaign is still in review");
  say("ok", "the barred key's confirm, void and contest are each refused with TeamKeyHoldsEntry; nothing moved");
  // Another team key, holding no entry in the campaign, confirms; the entries are tallied first (NotTallied otherwise).
  await tallyAll(cx);
  expectOk(
    await send(w.rpc, w.team, [await B.buildTeamConfirmResult({ teamMember: w.team, campaign: open.campaign })]),
    "team_confirm_result by a team key with no entry",
  );
  c = await readCampaign(cx, open.campaign);
  check(
    c.status === Status.Settling && c.outcome === Outcome.Yes,
    "the other team key's confirmation settles the campaign YES",
  );
  const paid = await payAll(cx, { outcome: "Yes" });
  return `the barred key (an entry, named to the team after it) refused confirm, void and contest with 6411, bytes unchanged; another team key confirmed YES; ${paid.parties} wallets paid as owed`;
};

export const teamLockRuns: Record<string, Scenario> = { tl: teamLock };
