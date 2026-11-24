/**
 * Purpose: the read API decodes the question expansion's campaigns (QUESTION-FORMATS-SPEC 1.0.2 section 15; Sprint 46,
 *          lane qs), through its own snapshot over a scripted RPC: every campaign of the v5 devnet capture
 *          (tests/fixtures/campaigns-v5.json) decodes byte for byte (the decoded account encodes back to its captured
 *          bytes) with P-1's byte at 0 and its JSON as the account says; kinds 9 and 10 decode by name; a campaign whose
 *          enum byte no variant names is a hard error, never listed with a guess, and named for the alert (the fix
 *          round); and no campaign's JSON exposes a void's `observed` (red team F8: a kind 9 tie carries the Clock's
 *          slot there). Since Sprint 47, kind 19 (its metric account the Cake, its `observed` the winners' bits) decodes,
 *          lists, and shows a kind 0's fields and no `observed`, on a YES, a NO and a void. No cluster.
 * Version: 0.2.0 (Sprint 47: kind 19; 0.1.1, the fix round: the refusal named)
 * Sprint:  46 (lane qs); 47 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { getBase64Decoder, getBase58Encoder } from "@solana/kit";
import {
  ACCOUNT_TAG,
  decodeCampaign,
  getCampaignDecoder,
  Outcome,
  PROGRAM_ID,
  ReaderKind,
  Status,
  VoidReason,
  type SolanaRpc,
} from "@brot/sdk/read";

import { getCampaignEncoder } from "../../../packages/sdk/src/idl/generated/accounts";
import { toCampaign } from "../src/dto";
import { takeSnapshot } from "../src/snapshot";

const DIR = "tests/fixtures";
const capture = JSON.parse(readFileSync(`${DIR}/campaigns-v5.json`, "utf8")) as {
  campaigns: { address: string; kind: number }[];
  accounts: Record<string, { owner: string }>;
};
const bytesOf = (address: string) => new Uint8Array(readFileSync(`${DIR}/campaigns-v5-${address}.bin`));
const CLOCK = "SysvarC1ock11111111111111111111111111111111";
const SLOT = 524_000_123n;

/** A captured campaign turned into another kind's account, re-encoded by the generated client. */
function asKind(kind: number, over: Record<string, unknown> = {}): Uint8Array {
  const c = getCampaignDecoder().decode(bytesOf(capture.campaigns[0]!.address));
  return new Uint8Array(getCampaignEncoder().encode({ ...c, kind, ...over } as never));
}

/** An RPC whose campaign listing is `accounts`, with the capture's Clock and nothing else. */
function rpcOf(accounts: { address: string; data: Uint8Array }[]) {
  const send = <T>(value: T) => ({ send: async () => value });
  const b64 = (bytes: Uint8Array) => getBase64Decoder().decode(bytes);
  const clock = new Uint8Array(40);
  new DataView(clock.buffer).setBigUint64(0, 524_091_817n, true);
  new DataView(clock.buffer).setBigInt64(32, 1_795_115_387n, true);
  return {
    getProgramAccounts: (_: string, config: { filters: { memcmp?: { bytes: string } }[] }) => {
      const tag = getBase58Encoder().encode(config.filters[1]!.memcmp!.bytes)[0];
      const listed = tag === ACCOUNT_TAG.campaign ? accounts : [];
      return send(
        listed.map((a) => ({ pubkey: a.address, account: { owner: PROGRAM_ID, data: [b64(a.data), "base64"] } })),
      );
    },
    getAccountInfo: (at: string) =>
      send({
        value:
          at === CLOCK ? { owner: "Sysvar1111111111111111111111111111111111111", data: [b64(clock), "base64"] } : null,
      }),
  } as unknown as SolanaRpc;
}

describe("the read API and the question expansion's campaigns", () => {
  test("every captured campaign decodes byte for byte, holds P-1's byte at 0, and its JSON is the account's", async () => {
    const accounts = capture.campaigns.map((k) => ({ address: k.address, data: bytesOf(k.address) }));
    const snap = await takeSnapshot(rpcOf(accounts));
    expect(snap.rows.map((r) => String(r.address)).sort()).toEqual(capture.campaigns.map((k) => k.address).sort());
    for (const r of snap.rows) {
      const data = bytesOf(r.address);
      expect(new Uint8Array(getCampaignEncoder().encode(r.campaign))).toEqual(data);
      expect(r.campaign.reserved[0]).toBe(0);
      const json = toCampaign(r);
      expect([json.kind, json.target, json.deadline_at]).toEqual([
        ReaderKind[r.campaign.kind],
        r.campaign.target.toString(),
        r.campaign.deadlineAt.toString(),
      ]);
    }
  });

  test("kinds 9 and 10 decode by name; an enum byte no variant names is never listed", async () => {
    const accounts = [
      { address: "Kind9111111111111111111111111111111111111111", data: asKind(ReaderKind.ClockAtLeast) },
      { address: "Kind1011111111111111111111111111111111111111", data: asKind(ReaderKind.StakeShareAtLeast) },
    ];
    const unknown = asKind(ReaderKind.ClockAtLeast);
    unknown[kindOffset()] = 20;
    expect(() => decodeCampaign({ owner: PROGRAM_ID, data: unknown })).toThrow();
    const refused: string[][] = [];
    const snap = await takeSnapshot(
      rpcOf([...accounts, { address: "Kind2011111111111111111111111111111111111111", data: unknown }]),
      (address, kind, error) => void refused.push([address, kind, error]),
    );
    expect(snap.rows.map((r) => toCampaign(r).kind).sort()).toEqual(["ClockAtLeast", "StakeShareAtLeast"]);
    // The fix round (red team L3): the refused account is named for the `undecodable_event` alert.
    expect(refused).toEqual([["Kind2011111111111111111111111111111111111111", "campaign", expect.any(String)]]);
  });

  test("no campaign's JSON exposes a void's observed value, a kind 9 tie's Clock slot included", async () => {
    const tie = asKind(ReaderKind.ClockAtLeast, {
      ...{ status: Status.InReview, outcome: Outcome.Void, voidReason: VoidReason.MissedWindow, observedValue: SLOT },
      metricAccount: CLOCK,
    });
    const snap = await takeSnapshot(rpcOf([{ address: "Tie11111111111111111111111111111111111111111", data: tie }]));
    expect(snap.rows[0]!.campaign.observedValue).toBe(SLOT);
    const text = JSON.stringify(toCampaign(snap.rows[0]!));
    expect(text).not.toMatch(/observed/i);
    expect(text).not.toContain(String(SLOT));
  });

  // Sprint 47: kind 19, whose metric account is its Cake and whose `observed` is the Cake's winners' bits.
  test("kind 19 decodes and lists with its Cake; its JSON has a kind 0's fields and no observed", async () => {
    const CAKE = `${"1".repeat(31)}5`;
    const at = (name: string) => `${name}${"1".repeat(44 - name.length)}`;
    const kind19 = [
      { outcome: Outcome.Yes, observedValue: 98_761n },
      { outcome: Outcome.No, observedValue: 98_762n },
      { outcome: Outcome.Void, voidReason: VoidReason.StaleFeed, observedValue: 98_763n },
    ].map((over, i) => ({
      address: at(`KindCake${"abc"[i]}`),
      data: asKind(ReaderKind.CakeAnswer, { status: Status.InReview, metricAccount: CAKE, target: 0n, ...over }),
    }));
    const price = { address: at("KindPrice"), data: asKind(ReaderKind.PriceTouch) };
    const snap = await takeSnapshot(rpcOf([...kind19, price]));
    const json = new Map(snap.rows.map((r) => [String(r.address), toCampaign(r)]));
    const fields = Object.keys(json.get(price.address)!).sort();
    for (const { address } of kind19) {
      const c = json.get(address)!;
      expect([c.kind, c.metric_account]).toEqual(["CakeAnswer", CAKE]);
      expect(Object.keys(c).sort()).toEqual(fields);
      expect(JSON.stringify(c)).not.toMatch(/observed|9876/i);
    }
  });
});

/** Where `kind` sits in the account: found by encoding two campaigns that differ only there. */
function kindOffset(): number {
  const a = asKind(ReaderKind.PriceTouch);
  const b = asKind(ReaderKind.SupplyAtMost);
  return a.findIndex((byte, i) => byte !== b[i]);
}
