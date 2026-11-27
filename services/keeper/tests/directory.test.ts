/**
 * Purpose: the campaign directory (RPC audit 2026-11-18): the first cycle lists before its head batch and the second
 *          lists again (the first kept no stamp); after that the campaigns come from the head batch, until the config
 *          account's bytes move (with `open_campaigns` moved or not), the house opener's or a team key's lamports move
 *          (a house opening), a known campaign reads back missing or not a campaign, or RELIST_MS passes; nothing
 *          moving lists nothing. The openers ride in the head batch's hints. What a cycle wants is read by the next
 *          head batch only. A fake RPC that serves the listing and counts it; the head batch is built by the test.
 * Version: 0.2.0 (the config's bytes and the openers' lamports; 0.1.0, the RPC audit)
 * Sprint:  RPC audit, 2026-11-18
 */
import { describe, expect, test } from "bun:test";
import { getBase64Decoder, type Address } from "@solana/kit";
import {
  ACCOUNT_LEN,
  ACCOUNT_TAG,
  LAYOUT_VERSION,
  PROGRAM_ID,
  type GlobalConfig,
  type SolanaRpc,
} from "@brot/sdk/read";

import { getGlobalConfigEncoder } from "../../../packages/sdk/src/idl/generated/accounts/globalConfig";
import { createDirectory, openersOf, RELIST_MS, type Directory, type HeadAccount } from "../src/directory";
import { configWith, KEY } from "./kit/accounts";

/** A campaign account's bytes: zeros under the program's tag and layout version. */
function campaignBytes(): Uint8Array {
  const data = new Uint8Array(ACCOUNT_LEN.campaign);
  data.set([ACCOUNT_TAG.campaign, LAYOUT_VERSION.campaign]);
  return data;
}

/** A config naming KEY(11) the house opener and KEY(12) its one team key, at `open_campaigns` = `open`. */
function config(open: number, over: Partial<GlobalConfig> = {}): GlobalConfig {
  const base = configWith({ openCampaigns: open, teamLen: 1, ...over });
  return { ...base, roles: { ...base.roles, houseOpener: KEY(11) }, team: [KEY(12), ...base.team.slice(1)] };
}

const account = (a: string, data: Uint8Array, lamports: bigint, owner: string = PROGRAM_ID): [string, HeadAccount] => [
  a,
  { address: a, owner: owner as Address, data, lamports },
];

/** The program's campaigns and the openers' wallets; the listing serves the campaigns and is counted. */
function fakeChain(...at: number[]) {
  const accounts = new Map<string, Uint8Array>(at.map((n) => [KEY(n), campaignBytes()]));
  const wallets = new Map<string, bigint>([
    [KEY(11), 5_000_000_000n],
    [KEY(12), 7_000_000_000n],
  ]);
  let lists = 0;
  const rpc = {
    getProgramAccounts: () => ({
      send: async () => {
        lists++;
        return [...accounts].map(([pubkey, data]) => ({
          pubkey,
          account: { owner: PROGRAM_ID, data: [getBase64Decoder().decode(data), "base64"], lamports: 1n },
        }));
      },
    }),
  } as unknown as SolanaRpc;
  const head = () =>
    new Map<string, HeadAccount | null>([
      ...[...accounts].map(([a, data]) => account(a, data, 1n)),
      ...[...wallets].map(([a, lamports]) => account(a, new Uint8Array(), lamports, KEY(0))),
    ]);
  return { accounts, wallets, rpc, head, lists: () => lists };
}

type Chain = ReturnType<typeof fakeChain>;

/** One cycle as chain.ts runs it: the start, then the campaigns from the head batch read with `cfg`. */
async function cycle(dir: Directory, chain: Chain, cfg: GlobalConfig, head = chain.head()) {
  const { hints } = await dir.startCycle(chain.rpc);
  const raw = { address: KEY(30), owner: PROGRAM_ID, data: new Uint8Array(getGlobalConfigEncoder().encode(cfg)) };
  const got = await dir.campaigns(chain.rpc, { raw, decoded: cfg }, head);
  return { hints, listed: got.listed, at: got.campaigns.map((c) => c.address as Address) };
}

/** The first two cycles, which list (the second because the first kept no stamp). */
async function warm(dir: Directory, chain: Chain, cfg: GlobalConfig) {
  for (let i = 0; i < 2; i++) expect((await cycle(dir, chain, cfg)).listed).toBe(true);
}

describe("the campaign directory", () => {
  test("the first cycle lists before its head batch, the second lists again, then the head batch answers", async () => {
    const chain = fakeChain(1);
    const dir = createDirectory();
    expect(await cycle(dir, chain, config(1))).toMatchObject({ listed: true, at: [KEY(1)], hints: [] });
    expect((await cycle(dir, chain, config(1))).listed).toBe(true);
    expect(chain.lists()).toBe(2);
    // The openers the last config named ride in the head batch, before the known campaigns.
    const third = await cycle(dir, chain, config(1));
    expect(third).toEqual({ listed: false, at: [KEY(1)], hints: [KEY(11), KEY(12), KEY(1)] });
    expect(openersOf(config(1))).toEqual([KEY(11), KEY(12)]); // the all-ones default keys are left out
  });

  test("nothing moves: no listing, cycle after cycle", async () => {
    const chain = fakeChain(1, 2);
    const dir = createDirectory();
    await warm(dir, chain, config(2));
    for (let i = 0; i < 5; i++) {
      expect(await cycle(dir, chain, config(2))).toMatchObject({ listed: false, at: [KEY(1), KEY(2)] });
    }
    expect(chain.lists()).toBe(2);
  });

  test("an opener's lamports move (a house opening, no count moved): listed again and the campaign read", async () => {
    const chain = fakeChain(1);
    const dir = createDirectory();
    await warm(dir, chain, config(1));
    chain.accounts.set(KEY(3), campaignBytes());
    chain.wallets.set(KEY(11), 5_000_000_000n - 4_195_103_376n); // the house opener paid the campaign's rent
    expect(await cycle(dir, chain, config(1))).toMatchObject({ listed: true, at: [KEY(1), KEY(3)] });
    expect((await cycle(dir, chain, config(1))).listed).toBe(false);
    chain.wallets.set(KEY(12), 6_999_995_000n); // a team key's lamports move too
    expect((await cycle(dir, chain, config(1))).listed).toBe(true);
    expect(chain.lists()).toBe(4);
  });

  test("the config's bytes move with open_campaigns unchanged (an opening and a finalize in one cycle): listed", async () => {
    const chain = fakeChain(1);
    const dir = createDirectory();
    await warm(dir, chain, config(1));
    chain.accounts.set(KEY(2), campaignBytes()); // one opened, another finalized: the count is back at 1
    const moved = config(1, { paramsVersion: 1 });
    expect(moved.openCampaigns).toBe(config(1).openCampaigns);
    expect(await cycle(dir, chain, moved)).toMatchObject({ listed: true, at: [KEY(1), KEY(2)] });
    expect((await cycle(dir, chain, moved)).listed).toBe(false);
    expect((await cycle(dir, chain, config(2, { paramsVersion: 1 }))).listed).toBe(true); // a paid opening
    expect(chain.lists()).toBe(4);
  });

  test("a known campaign missing from the head batch, read back null or not a campaign: listed again", async () => {
    const chain = fakeChain(1, 2);
    const dir = createDirectory();
    await warm(dir, chain, config(2));
    chain.accounts.delete(KEY(1)); // closed at the head batch's slot: it leaves the directory
    const closed = new Map([...chain.head(), [KEY(1), null]]);
    expect(await cycle(dir, chain, config(2), closed)).toMatchObject({ listed: true, at: [KEY(2)] });
    expect(await cycle(dir, chain, config(2))).toMatchObject({ listed: false, at: [KEY(2)] });
    const absent = new Map([...chain.head()].filter(([a]) => a !== KEY(2)));
    expect((await cycle(dir, chain, config(2), absent)).listed).toBe(true);
    const stranger = new Map([...chain.head(), account(KEY(2), campaignBytes(), 1n, KEY(9))]);
    expect((await cycle(dir, chain, config(2), stranger)).listed).toBe(true);
    expect(chain.lists()).toBe(5);
  });

  test("the timer lists at RELIST_MS, not before, or when the clock moved back; a failed listing is tried again", async () => {
    let wall = 1_000;
    const chain = fakeChain(1);
    const dir = createDirectory({ now: () => wall });
    await warm(dir, chain, config(1));
    wall += RELIST_MS - 1;
    expect((await cycle(dir, chain, config(1))).listed).toBe(false);
    wall += 1;
    const failing = { ...chain, rpc: { getProgramAccounts: () => ({ send: () => Promise.reject(new Error("429")) }) } };
    await expect(cycle(dir, failing as unknown as Chain, config(1))).rejects.toThrow("429");
    expect((await cycle(dir, chain, config(1))).listed).toBe(true);
    wall -= 10;
    expect((await cycle(dir, chain, config(1))).listed).toBe(true);
    expect(RELIST_MS).toBe(300_000);
  });

  test("what a cycle wants is read by the next head batch only", async () => {
    const chain = fakeChain(1);
    const dir = createDirectory();
    await cycle(dir, chain, config(1));
    dir.want([KEY(20), KEY(21)]);
    expect((await cycle(dir, chain, config(1))).hints).toEqual([KEY(11), KEY(12), KEY(1), KEY(20), KEY(21)]);
    expect((await cycle(dir, chain, config(1))).hints).toEqual([KEY(11), KEY(12), KEY(1)]);
  });
});
