/**
 * Purpose: open one short-lived BTC/USD price campaign on devnet for the keeper's real-resolve test (Sprint 06):
 *          target 1.2% above the sponsored price (past its confidence band, at the 1% minimum distance), four-day
 *          deadline (the devnet build needs 3 to 90 days; DurationTooShort is 0x17a3). A house campaign, opened free
 *          through `house_open_campaign` since Sprint 25 by the house opener (HOUSE_KEYPAIR) when given, else by the
 *          team key (TEAM_KEYPAIR), which the program allows only while another team key exists to judge it.
 * Version: 0.1.2 (2026-10-26: the house opener when given; 0.1.1, Sprint 25: a house opening)
 * Sprint:  06 (server and primary keeper), the real-resolve test; 25
 *
 * Run: TEAM_KEYPAIR=/path/team.json bun scripts/devnet-open-test.ts -- --cluster devnet
 */
import { DEVNET_FEEDS, ReaderKind, campaignAddress, readPriceUpdate, sponsoredPriceAddress } from "@brot/sdk/read";
import { buildHouseOpenCampaign, randomCampaignId } from "@brot/sdk/tx";

import { check, openSession, step } from "./devnet";
import { account, clock, expectOk, send } from "./validator/rpc";

const DAY = 86_400n;

async function main() {
  const s = await openSession(import.meta.path);
  try {
    await s.freshPrices();
    const hex = DEVNET_FEEDS.find(([, name]) => name === "Crypto.BTC/USD")![0];
    const found = (await account(s.rpc, await sponsoredPriceAddress(hex)))!;
    const reading = readPriceUpdate(found.owner, found.data, hex);
    const target = ((reading.price + reading.conf) * 1012n) / 1000n;
    const now = (await clock(s.rpc)).unixTimestamp;
    step(`BTC/USD above ${target} (now ${reading.price}e${reading.exponent}, conf ${reading.conf})`);
    const args = {
      kind: ReaderKind.PriceTouch,
      feedId: hex,
      target,
      deadlineAt: now + 4n * DAY,
      id: randomCampaignId(),
      expectedParamsVersion: (await s.config()).paramsVersion,
    };
    const questionGridSecs = (await s.config()).schedule.questionDeadlineGridSecs;
    const opener = s.opener ?? s.team;
    const ix = await buildHouseOpenCampaign({ opener, args, questionGridSecs });
    const sent = expectOk(await send(s.rpc, opener, [ix]), "open the test campaign");
    check(sent.events[0]?.name === "CampaignOpened", `campaign ${args.id} at ${await campaignAddress(args.id)}`);
  } finally {
    s.stop?.();
  }
}

await main();
