/**
 * Purpose: the Sprint 02 accounts (layout version 1) and this sprint's reserve changes. The reserve took the
 *          `epoch` and `min_entry_lamports` of the campaign (16 of its 64 reserved bytes, the reserve now 48)
 *          and `join_count` of the Entry (4 of 16, the reserve now 12). Both accounts keep their size and their
 *          first bytes, so a version 1 account reads the same, with the new fields zero. The pure checks run
 *          now; the program check needs the binary (integration).
 * Version: 0.1.0 (Sprint 23: the v2 layouts keep every v1 field at its v1 offset and add a reserve; the v2 binary
 *          refuses a v1 account by its length, and a v2-sized one at version 1 by its version: no migration, the v5
 *          program has a new id)
 * Sprint:  04 (contract freeze, lane E); the scaffold of Sprints 14–15 (2026-10-13) takes the rest of the reserve; 23
 */
import { describe, expect, test } from "bun:test";
import { getAddressEncoder, getProgramDerivedAddress, lamports, type Address } from "@solana/kit";

import { BTC_PRICE, initConfig, join, newId } from "./flows";
import { setBtc } from "./invariant-harness";
import { decode, encode, layoutSize, offsetOf, type Layout } from "./layouts";
import * as I from "./instructions";
import * as P from "./program";
import { balance, createWorld, expectError, expectOk, fundedWallet, now, rentFor, send, type World } from "./setup";
import { CAMPAIGN, ENTRY } from "./structs";
import { CAMPAIGN_V5, ENTRY_V5 } from "./structs-v5";

/**
 * The fields this sprint and Sprint 03 took out of the Campaign's 64 reserved bytes (the amendment included), and
 * Sprint 15's `sealed_fees_open`, its last 4.
 */
const CAMPAIGN_ADDED = [
  "epoch",
  "min_entry_lamports",
  "publish_time",
  "late_yes",
  "late_no",
  "entries_untallied",
  "one_sided_fees",
  "creator_share_reserved",
  "sealed_fees_open",
];
/** The fields the Entry took out of its 16 reserved bytes (the amendment included). */
const ENTRY_ADDED = ["join_count", "joins_tallied", "late_yes", "late_no"];

/** The fields the scaffold names after the v1 ones (Sprint 23), which a v1 account never had. */
const V5_FIELDS = new Set([...CAMPAIGN_V5, ...ENTRY_V5].map(([name]) => name));
/** Sprint 02's Campaign: this layout with the added fields back in the 64-byte reserve. */
export const CAMPAIGN_V1: Layout = [
  ...CAMPAIGN.filter(([name]) => !CAMPAIGN_ADDED.includes(name) && !V5_FIELDS.has(name) && name !== "_reserved"),
  ["_reserved", { bytes: 64 }],
];
/** Sprint 02's Entry: the added fields back in its 16 reserved bytes. */
export const ENTRY_V1: Layout = [
  ...ENTRY.filter(([name]) => !ENTRY_ADDED.includes(name) && !V5_FIELDS.has(name) && name !== "_reserved"),
  ["_reserved", { bytes: 16 }],
];

const SOL = P.SOL;
const text = (s: string) => new TextEncoder().encode(s);
const key = (a: Address) => getAddressEncoder().encode(a);

/** Every field of a version 1 campaign with a value, the reserve zero. */
function v1Values(): Record<string, unknown> {
  return {
    tag: P.AccountTag.Campaign,
    version: 1,
    bump: 254,
    vault_bump: 253,
    kind: P.ReaderKind.PriceTouch,
    direction: P.Direction.Above,
    status: P.Status.Open,
    outcome: P.Outcome.Unresolved,
    id: 7n,
    creator: P.PROGRAM_ID,
    rent_payer: P.PROGRAM_ID,
    template_version: 1,
    creator_share_bps: 100,
    fee_bps: 1_000,
    one_sided_fee_bps: 100,
    feed_id: P.BTC_USD_FEED_ID,
    metric_account: P.BTC_USD_ACCOUNT,
    target: 9_000_000_000_000n,
    price_exponent: -8,
    max_age: 120,
    opens_at: 1_791_216_000n,
    entries_close_at: 1_791_300_000n,
    deadline_at: 1_791_500_000n,
    pool_yes: 4n * SOL,
    pool_no: 1n * SOL,
    first_baker: P.SYSTEM_PROGRAM_ID,
    entries_open: 3,
    paid_out_total: 0n,
  };
}

describe("layout version 1 (Sprint 02 accounts)", () => {
  test("v2 grows the reserve of the campaign and of the entry and keeps every v1 field where it was", () => {
    expect(layoutSize(CAMPAIGN_V1)).toBe(512);
    expect(layoutSize(CAMPAIGN)).toBe(1_024);
    // The scaffold's v5 fields start where v1's fields end (programs/brot-markets/tests/layout_v5.rs).
    expect(offsetOf(CAMPAIGN, "tier")).toBe(512);
    expect(layoutSize(ENTRY_V1)).toBe(100);
    expect(layoutSize(ENTRY)).toBe(192);
    expect(offsetOf(ENTRY, "flags")).toBe(108);
  });

  test("the reserve growth keeps the first bytes: everything before the new fields is where it was", () => {
    const values = v1Values();
    const epochAt = offsetOf(CAMPAIGN, "epoch");
    expect(epochAt).toBe(offsetOf(CAMPAIGN_V1, "_reserved"));
    const old = encode(CAMPAIGN_V1, { ...values, _reserved: new Uint8Array(64).fill(0xab) });
    const grown = encode(CAMPAIGN, {
      ...values,
      epoch: 0n,
      min_entry_lamports: 0n,
      publish_time: 0n,
      late_yes: 0n,
      late_no: 0n,
      entries_untallied: 0,
      one_sided_fees: 0n,
      creator_share_reserved: 0n,
      sealed_fees_open: 0,
    });
    expect(Buffer.from(grown.subarray(0, epochAt)).equals(Buffer.from(old.subarray(0, epochAt)))).toBe(true);
    // A version 1 account reads back under the new layout with the new fields at zero (padded: v2 is larger).
    const read = decode(CAMPAIGN, padded(old, CAMPAIGN));
    const filled = BigInt(`0x${"ab".repeat(8)}`);
    expect(read.epoch).toBe(filled);
    expect(read.min_entry_lamports).toBe(filled);
    expect(read.pool_yes).toBe(4n * SOL);
  });

  test("the reserve growth keeps the first bytes of the entry; a version 1 entry has join_count zero", () => {
    const old = encode(ENTRY_V1, {
      tag: P.AccountTag.Entry,
      version: 1,
      bump: 255,
      campaign: P.PROGRAM_ID,
      baker: P.PROGRAM_ID,
      amount_yes: SOL,
    });
    const grown = encode(ENTRY, {
      tag: P.AccountTag.Entry,
      version: 1,
      bump: 255,
      campaign: P.PROGRAM_ID,
      baker: P.PROGRAM_ID,
      amount_yes: SOL,
      join_count: 0,
      joins_tallied: 0,
      late_yes: 0n,
      late_no: 0n,
      amount_no: 0n,
      is_first: false,
    });
    expect(offsetOf(ENTRY, "join_count")).toBe(offsetOf(ENTRY_V1, "_reserved"));
    const at = offsetOf(ENTRY, "join_count");
    expect(Buffer.from(grown.subarray(0, at)).equals(Buffer.from(old.subarray(0, at)))).toBe(true);
    // The bytes the amendment added (the tally and the late totals) are zero in a version 1 entry.
    expect(grown.subarray(at).every((byte) => byte === 0)).toBe(true);
    // Read at the new size, a version 1 entry has join_count zero (its bytes past 100 are the new fields).
    const padded = new Uint8Array(layoutSize(ENTRY));
    padded.set(old);
    expect(decode(ENTRY, padded).join_count).toBe(0);
  });

  test("a version 1 campaign reads its minimum entry as zero (the program must not treat that as a minimum)", () => {
    expect(decode(CAMPAIGN, padded(encode(CAMPAIGN_V1, v1Values()), CAMPAIGN)).min_entry_lamports).toBe(0n);
  });

  test("the v2 binary refuses a v1 campaign and a v1 entry by their length, a v2-sized one at version 1 by its version", async () => {
    const w = await createWorld();
    await initConfig(w);
    const creator = await fundedWallet(w);
    const [baker, newcomer] = [await fundedWallet(w), await fundedWallet(w)];
    const t = now(w.client);
    const id = newId();
    const { campaign, vault, bump, vaultBump } = await v1Accounts(id);
    const data = encode(CAMPAIGN_V1, {
      ...v1Values(),
      tag: P.AccountTag.Campaign,
      version: 1,
      bump,
      vault_bump: vaultBump,
      id,
      creator: creator.address,
      rent_payer: creator.address,
      target: (BTC_PRICE * 11n) / 10n,
      opens_at: t - P.DAY,
      entries_close_at: t + P.DAY,
      deadline_at: t + 3n * P.DAY,
      pool_yes: SOL,
      pool_no: 0n,
      entries_open: 1,
      first_baker: baker.address,
    });
    setAccount(w, campaign, data, rentFor(w, data.length), P.PROGRAM_ID);
    setAccount(w, vault, new Uint8Array(0), rentFor(w, 0) + SOL, P.PROGRAM_ID);
    const entry = await P.entryPda(campaign, baker.address);
    const entryData = encode(ENTRY_V1, {
      tag: P.AccountTag.Entry,
      version: 1,
      bump: (
        await getProgramDerivedAddress({
          programAddress: P.PROGRAM_ID,
          seeds: [text("entry"), key(campaign), key(baker.address)],
        })
      )[1],
      campaign,
      baker: baker.address,
      amount_yes: SOL,
    });
    setAccount(w, entry, entryData, rentFor(w, entryData.length), P.PROGRAM_ID);
    setBtc(w, BTC_PRICE, now(w.client) - 5n);

    // Sprint 23: the v5 program runs at a new id with v2 accounts only, so no v1 account is ever read: a v1
    // campaign (512 bytes) is refused before its tag, and nothing moves.
    const before = balance(w, vault);
    // The kit's own join reads the campaign's metric account, which a v1 layout does not hold where v2 reads it.
    const newcomerJoin = async () =>
      send(w, [await I.joinCampaignIx(newcomer, campaign, P.BTC_USD_ACCOUNT, { side: P.Side.No, amount: SOL / 10n })]);
    expectError(await newcomerJoin(), "WrongLength");
    expect(balance(w, vault)).toBe(before);
    // The same campaign at the v2 size but still at version 1 is refused by its version.
    const v2Sized = new Uint8Array(layoutSize(CAMPAIGN));
    v2Sized.set(data);
    setAccount(w, campaign, v2Sized, rentFor(w, v2Sized.length), P.PROGRAM_ID);
    expectError(await newcomerJoin(), "WrongLayoutVersion");
    // At version 2 it loads; the baker's v1 entry (100 bytes, the Entry is 192 now) is then refused by its length.
    v2Sized[1] = P.LAYOUT_VERSION.Campaign;
    setAccount(w, campaign, v2Sized, rentFor(w, v2Sized.length), P.PROGRAM_ID);
    const ix = await I.joinCampaignIx(baker, campaign, P.BTC_USD_ACCOUNT, {
      side: P.Side.Yes,
      amount: SOL / 10n,
      joinIndex: 0,
    });
    expectError(await send(w, [ix]), "WrongLength");
  });
});

/** `data` zero-padded to `layout`'s size: a v1 account read under a larger v2 layout. */
function padded(data: Uint8Array, layout: Layout): Uint8Array {
  const out = new Uint8Array(layoutSize(layout));
  out.set(data);
  return out;
}

/** The PDAs of a version 1 campaign with its bumps (the bumps are stored; the program checks them). */
async function v1Accounts(id: bigint) {
  const [campaign, bump] = await getProgramDerivedAddress({
    programAddress: P.PROGRAM_ID,
    seeds: [text("campaign"), P.u64le(id)],
  });
  const [vault, vaultBump] = await getProgramDerivedAddress({
    programAddress: P.PROGRAM_ID,
    seeds: [text("vault"), key(campaign)],
  });
  return { campaign, vault, bump, vaultBump };
}

function setAccount(w: World, address: Address, data: Uint8Array, lamportsAmount: bigint, owner: Address) {
  w.client.svm.setAccount({
    address,
    data,
    executable: false,
    lamports: lamports(lamportsAmount),
    programAddress: owner,
    space: BigInt(data.length),
  });
}

function dataOf(w: World, address: Address): Uint8Array {
  const account = w.client.svm.getAccount(address);
  if (!account.exists) throw new Error(`no account ${address}`);
  return account.data;
}
