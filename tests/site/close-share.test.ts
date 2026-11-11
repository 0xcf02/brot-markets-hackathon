/**
 * Purpose: what the close-share reader of "My entries" and "My campaigns" reads (app/features/my-entries/close-share.ts):
 *          nothing where the program pays no creator share (a team opening; a prize or opening fee returned to the
 *          wallet; a share already settled by its event), each close once (a refresh asks the RPC nothing), and a
 *          close whose transactions did not all read back again on the next read. The reserve the close really pays is
 *          tested through a whole cycle in received.test.ts. Filter: `bun test tests/ -t "close share"`.
 * Version: 0.1.0
 * Sprint:  the creator's page (after Sprint 19's creation box)
 */
import { describe, expect, test } from "bun:test";
import { Origin, type DecodedEvent, type SolanaRpc } from "@brot/sdk/read";

import { sharesPaidAtClose } from "../../app/features/my-entries/close-share";

const WALLET = "3EgrFsDDBks8zG31rquNvtP1BR91BVArypwtiBg6XwMz";
const CAMPAIGNS = [
  "GiUVmcGthFhoXTqn7PrxEeuAGJLx1MsbN1v5RFzSVq3D",
  "Gu5JzTqabGTANn1xDztKxdjgQut1cPZiBS2Fj49f37PY",
  "5Rx8o5c5frxqF17mZwvTFg36ZcW5xU12ePojqDbj9n8o",
  "H78NVsrEVYLq2VpUGNL3wm9j1XAwLzPUXBnfmbPKCsLM",
  "Fg1TXgs5yvvTzXzk3rj9bdsAuPg1jZ8RycESXeAZD9wa",
];
const SIG = "5ExZnw9U4k1YCbVDXDTBumHCGTekW4ArV5PLxpBkqjZK6mJePpEjfQUtnrGoqmbfmD4RV3bRWo9WF1Ku41m7zChi";

const event = (name: string, data: Record<string, unknown>, signature = SIG) =>
  ({ name, data, blockTime: 1n, slot: 1n, key: { signature, ixIndex: 0, innerIndex: 0 } }) as unknown as DecodedEvent;
const closed = (campaign: string, signature = SIG) =>
  event("CampaignClosed", { campaign, rentPayer: WALLET }, signature);

/** An RPC that lists `landed` for any address and answers `getTransaction` with `tx`, counting both. */
function fakeRpc(landed: string[], tx: () => Promise<unknown>) {
  const calls = { lists: 0, transactions: 0 };
  const rpc = {
    getSignaturesForAddress: () => ({
      send: async () => (calls.lists++, landed.map((signature) => ({ signature, err: null }))),
    }),
    getTransaction: () => ({ send: async () => (calls.transactions++, tx()) }),
  } as unknown as SolanaRpc;
  return { rpc, calls };
}

describe("close share", () => {
  test("nothing is read where the program pays no creator share", async () => {
    const [team, refunded, settled] = CAMPAIGNS;
    const events = [
      event("CampaignOpened", { campaign: team, creator: WALLET, origin: Origin.House }),
      closed(team),
      event("PrizeSettled", { campaign: refunded, recipient: WALLET, prizeReturned: 5n, openingFeeReturned: 0n }),
      closed(refunded),
      event("CreatorShareSettled", { campaign: settled, creator: WALLET, amount: 7n }),
      closed(settled),
    ];
    const { rpc, calls } = fakeRpc([], () => Promise.reject(new Error("no read expected")));
    expect(await sharesPaidAtClose(rpc, WALLET, events)).toEqual(new Map());
    expect(calls).toEqual({ lists: 0, transactions: 0 });
  });

  test("a split's close is read once, and a refresh asks the RPC nothing", async () => {
    const split = CAMPAIGNS[3];
    // A split also emits PrizeSettled, with nothing returned: it is read.
    const events = [
      event("PrizeSettled", { campaign: split, recipient: WALLET, prizeReturned: 0n, openingFeeReturned: 0n }),
      closed(split),
    ];
    const { rpc, calls } = fakeRpc([], () => Promise.resolve(null));
    expect(await sharesPaidAtClose(rpc, WALLET, events)).toEqual(new Map());
    expect(calls.lists).toBe(1);
    await sharesPaidAtClose(rpc, WALLET, events);
    expect(calls.lists).toBe(1);
  });

  test("a close whose transactions did not all read back is read again next time", async () => {
    const campaign = CAMPAIGNS[4];
    const { rpc, calls } = fakeRpc([SIG], () => Promise.reject(new Error("429")));
    await sharesPaidAtClose(rpc, WALLET, [closed(campaign)]);
    await sharesPaidAtClose(rpc, WALLET, [closed(campaign)]);
    expect(calls).toEqual({ lists: 2, transactions: 2 });
  });
});
