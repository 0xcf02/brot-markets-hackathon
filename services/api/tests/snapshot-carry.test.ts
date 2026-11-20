/**
 * Purpose: the carried snapshot (snapshot-carry.ts, the RPC credit cut of 2026-11-18) against the whole read
 *          (`takeSnapshot`) on the same fake chain, step by step: the same Snapshot every time (all but `takenAt`),
 *          and one `getMultipleAccounts` when nothing changed. A listing again when the config moved (a paid opening),
 *          when a house opener's lamports moved (a house opening, which never moves `open_campaigns`), when a listing
 *          answered from an older slot, and every five minutes; the sponsors again when a campaign's sponsor fields
 *          moved; a closed campaign gone without a listing; ProgramData every ten minutes, and at once after a failed
 *          read; past 98 campaigns, a second batch call.
 * Version: 0.1.0
 * Sprint:  RPC credit cut, 2026-11-18
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";
import { Origin, Outcome, programDataAddress, Status } from "@brot/sdk/read";

import { DEPLOY_MS, RELIST_MS, createSnapshotter } from "../src/snapshot-carry";
import { takeSnapshot, type Snapshot } from "../src/snapshot";
import { fakeChain, KEY } from "./snapshot-chain";

const [HOUSE, TEAM, CREATOR] = [KEY(20), KEY(21), KEY(22)];
const [C1, C2, C3, C4, S1, S2] = [KEY(1), KEY(2), KEY(3), KEY(4), KEY(11), KEY(12)];
const open = (id: number, over = {}) => ({
  ...{ id: BigInt(id), status: Status.Open, creator: CREATOR, eventSeq: 1n, opensAt: 1_799_999_000n },
  ...{ entriesCloseAt: 1_800_000_600n, deadlineAt: 1_800_003_600n },
  ...over,
});
const team = (keys: Address[]) => [...keys, ...Array(5 - keys.length).fill("11111111111111111111111111111111")];

async function world() {
  const chain = await fakeChain();
  const clock = { ms: 1_000_000 };
  const config = {
    openCampaigns: 1,
    roles: { creditsAuthority: KEY(23), houseOpener: HOUSE, voucherAuthority: KEY(24) },
  };
  const setConfig = (over = {}) => chain.setConfig({ ...config, team: team([TEAM]), teamLen: 1, ...over } as never);
  setConfig();
  chain.setWallet(HOUSE, 5_000_000_000n);
  chain.setWallet(TEAM, 5_000_000_000n);
  chain.deploy(452_000_123n);
  chain.setCampaign(C1, open(7, { origin: Origin.Paid, sponsorsOpen: 1, sponsorPrizeLamports: 10n }));
  chain.setCampaign(C2, open(3, { origin: Origin.House }));
  chain.setSponsor(S1, { campaign: C1, sponsor: KEY(25), prizeLamports: 10n, addedAt: 5n });
  const carried = createSnapshotter({ now: () => clock.ms });
  /** Both reads of the chain as it is now: the carried snapshot equals the whole read; its calls are returned. */
  const step = async () => {
    const [whole, mine] = [chain.rpc(), chain.rpc()];
    const { takenAt: _a, ...expected } = await takeSnapshot(whole.rpc);
    const { takenAt: _b, ...got } = (await carried.take(mine.rpc)) as Snapshot;
    expect(got).toEqual(expected);
    clock.ms += 15_000;
    return mine.calls;
  };
  return { chain, clock, carried, step, setConfig };
}

const IDLE = ["getMultipleAccounts"];
const RELIST = ["getMultipleAccounts", "getProgramAccounts:campaign"];

describe("the carried snapshot is the whole read, for less", () => {
  test("first run, the openers' first read, then one call while idle; every change seen in the same snapshot", async () => {
    const w = await world();
    expect(await w.step()).toEqual([...RELIST, "getProgramAccounts:prizeSponsor", "getAccountInfo"]);
    expect(await w.step()).toEqual(RELIST); // the openers' lamports are read for the first time
    expect(await w.step()).toEqual(IDLE);

    // An entry: the campaign's bytes and eventSeq move, nothing else; the batch already reads it.
    const mark = w.carried.mark();
    w.chain.setCampaign(C1, open(7, { poolYes: 5_000n, eventSeq: 2n, sponsorsOpen: 1, sponsorPrizeLamports: 10n }));
    expect(await w.step()).toEqual(IDLE);
    expect(w.carried.mark()).not.toBe(mark);

    // A paid opening moves `open_campaigns`: listed again.
    w.chain.setCampaign(C3, open(9, { origin: Origin.Paid }));
    w.setConfig({ openCampaigns: 2 });
    expect(await w.step()).toEqual(RELIST);
    expect(await w.step()).toEqual(IDLE);

    // A house opening leaves the config as it was; the house opener paid the rent.
    w.chain.setCampaign(C4, open(1, { origin: Origin.House }));
    w.chain.setWallet(HOUSE, 4_990_000_000n);
    expect(await w.step()).toEqual(RELIST);
    expect(await w.step()).toEqual(IDLE);
  });

  test("a sponsor added or settled lists the sponsors again; a closed campaign leaves without a listing", async () => {
    const w = await world();
    for (let i = 0; i < 3; i++) await w.step();
    w.chain.setSponsor(S2, { campaign: C2, sponsor: KEY(26), prizeLamports: 20n, addedAt: 6n });
    w.chain.setCampaign(
      C2,
      open(3, { origin: Origin.House, sponsorsOpen: 1, sponsorPrizeLamports: 20n, eventSeq: 2n }),
    );
    expect(await w.step()).toEqual([...IDLE, "getProgramAccounts:prizeSponsor"]);
    w.chain.remove(S1);
    w.chain.setCampaign(
      C1,
      open(7, { status: Status.Settled, outcome: Outcome.Yes, sponsorsOpen: 0, sponsorPrizeLamports: 10n }),
    );
    expect(await w.step()).toEqual([...IDLE, "getProgramAccounts:prizeSponsor"]);
    w.chain.remove(C1); // close_campaign: the account is gone, so is its row
    const calls = await w.step();
    expect(calls).toEqual([...IDLE, "getProgramAccounts:prizeSponsor"]); // the set of campaigns moved
    expect(await w.step()).toEqual(IDLE);
  });

  test("the clock alone moves the public states, in one call", async () => {
    const w = await world();
    for (let i = 0; i < 3; i++) await w.step();
    w.chain.state.unixTimestamp += 3_600n; // past the entries' close and the deadline
    w.chain.state.slot += 9_000n;
    expect(await w.step()).toEqual(IDLE);
  });

  test("a listing from an older slot than the batch is made again at the next snapshot", async () => {
    const w = await world();
    for (let i = 0; i < 3; i++) await w.step();
    w.chain.state.listingLag = 2n;
    w.setConfig({ openCampaigns: 2 });
    expect(await w.step()).toEqual(RELIST);
    w.chain.state.listingLag = 0n;
    expect(await w.step()).toEqual(RELIST);
    expect(await w.step()).toEqual(IDLE);
  });

  test("every five minutes both listings again, whatever moved", async () => {
    const w = await world();
    for (let i = 0; i < 3; i++) await w.step();
    w.clock.ms += RELIST_MS;
    expect(await w.step()).toEqual([...RELIST, "getProgramAccounts:prizeSponsor"]);
    expect(await w.step()).toEqual(IDLE);
  });

  test("ProgramData every ten minutes (an upgrade waits for it), and again at once after a failed read", async () => {
    const w = await world();
    for (let i = 0; i < 3; i++) await w.step();
    w.chain.deploy(452_000_999n);
    expect((await w.carried.take(w.chain.rpc().rpc)).deploySlot).toBe(452_000_123n); // carried for its ten minutes
    w.clock.ms += DEPLOY_MS;
    expect(await w.step()).toContain("getAccountInfo"); // and the same slot as the whole read's
    w.chain.remove(await programDataAddress());
    w.clock.ms += DEPLOY_MS;
    expect(await w.step()).toContain("getAccountInfo"); // unknown (null), as the whole read says
    expect(await w.step()).toEqual([...IDLE, "getAccountInfo"]); // an unknown slot is read again at the next snapshot
  });

  test("past 98 campaigns the batch takes a second call, in order", async () => {
    const w = await world();
    for (let n = 0; n < 120; n++) w.chain.setCampaign(KEY(1_000 + n), open(100 + n));
    for (let i = 0; i < 2; i++) await w.step();
    expect(await w.step()).toEqual([...IDLE, ...IDLE]);
  });
});
