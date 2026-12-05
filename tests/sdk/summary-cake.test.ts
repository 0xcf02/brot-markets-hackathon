/**
 * Purpose: the signed-bytes summary of the Cake's four instructions and of a kind 19 re-read's extra proofs
 *          (packages/sdk/src/tx/summary-cake.ts): each SDK-built instruction trusted on devnet and said in words from its
 *          bytes (the feeds by the devnet list, a pool by its address, the rent apart), refused on mainnet and when the
 *          summary was not told the cluster; and every shape the program would refuse untrusted: a pool missing or
 *          extra, a proof per subject named, a touch or a stamp (not built), a radius, a re-read's extra proofs on a
 *          campaign not read as kind 19, or more than four. Needs no binary.
 * Version: 0.1.0
 * Sprint:  47 (lane qw: the Cake and kind 19)
 */
import { describe, expect, test } from "bun:test";
import { AccountRole, generateKeyPairSigner, type Address, type Instruction } from "@solana/kit";

import { Format, ReaderKind, SubjectSource, type Campaign } from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import * as P from "../brot/program";
import { poolLine } from "./cake-pairs";

const devnet = (ixs: Instruction[], campaigns?: Map<string, Campaign>) =>
  T.summarizeInstructions(ixs, { context: { cluster: "devnet", campaigns } });
const withExtra = (ix: Instruction, ...extra: { address: Address; role: AccountRole }[]): Instruction => ({
  ...ix,
  accounts: [...(ix.accounts ?? []), ...extra],
});
const dataWith = (ix: Instruction, at: number, byte: number): Instruction => {
  const data = Uint8Array.from(ix.data ?? []);
  data[at] = byte;
  return { ...ix, data };
};

async function setUp() {
  const who = await generateKeyPairSigner();
  const [a, b] = [(await generateKeyPairSigner()).address, (await generateKeyPairSigner()).address];
  const campaign = await P.campaignPda(47n);
  const ask: T.CakeAsk = {
    format: Format.Duel,
    subjects: [
      { source: SubjectSource.PythPrice, group: 0, feedIndex: 3 },
      { source: SubjectSource.PythPrice, group: 1, feedIndex: 1 },
    ],
    deadlineAt: 1_800_000_000n,
  };
  const create = await T.buildCakeCreate({ payer: who, campaign, ask });
  const record = await T.buildCakeRecord({ owner: campaign, what: "baseline", subjects: [0, 1], accounts: [a, b] });
  const resolve = await T.buildCakeResolve({ owner: campaign });
  const release = await T.buildCakeRelease({ owner: campaign, payer: who.address });
  return { who, a, b, campaign, create, record, resolve, release };
}

describe("the summary of the Cake's instructions", () => {
  test("each is trusted on devnet and said from its bytes; none on mainnet or with no cluster named", async () => {
    const s = await setUp();
    const said = devnet([s.create, s.record, s.resolve, s.release]);
    expect(said.trusted).toBe(true);
    expect(said.lamportsAtMost).toBe(0n);
    const [create, record, resolve, release] = said.items.map((i) => i.text);
    expect(create).toContain("price of SOL/USD (side A), price of ETH/USD (side B)");
    expect(create).toContain(`only an opening by ${s.who.address} in this same slot attaches it`);
    expect(create).toContain("at most 0.015144960 SOL");
    expect(record).toContain(`Record the baseline of subject 0, 1 of the Cake`);
    expect(record).toContain(`from ${s.a}, ${s.b}`);
    expect(resolve).toContain("Resolve the Cake");
    expect(release).toContain(`its rent goes back to ${s.who.address}`);
    for (const ix of [s.create, s.record, s.resolve, s.release]) {
      expect(T.summarizeInstructions([ix], { context: { cluster: "mainnet" } }).trusted).toBe(false);
      expect(T.summarizeInstructions([ix]).trusted).toBe(false);
    }
  });

  test("a Cake on stake pools takes exactly its pools, read-only; a price Cake none", async () => {
    const s = await setUp();
    const pools = await T.buildCakeCreate({ payer: s.who, campaign: s.campaign, ask: poolLine(s.a, s.b).sdk });
    expect(devnet([pools]).trusted).toBe(true);
    expect(devnet([pools]).items[0]!.text).toContain(
      `stake pool size (SOL) of ${s.a}, stake pool size (SOL) of ${s.b}`,
    );
    const short = { ...pools, accounts: (pools.accounts ?? []).slice(0, -1) };
    const writable = withExtra(short, { address: s.b, role: AccountRole.WRITABLE });
    const priceWithPool = withExtra(s.create, { address: s.a, role: AccountRole.READONLY });
    for (const ix of [short, writable, priceWithPool]) expect(devnet([ix]).trusted).toBe(false);
  });

  test("a record names one account per subject; a touch, a stamp, a moment or a radius is refused", async () => {
    const s = await setUp();
    const missing = { ...s.record, accounts: (s.record.accounts ?? []).slice(0, -1) };
    expect(devnet([missing]).trusted).toBe(false);
    expect(devnet([withExtra(s.record, { address: s.a, role: AccountRole.READONLY })]).trusted).toBe(false);
    const touch = devnet([dataWith(s.record, 1, 2)]);
    expect([touch.trusted, touch.lines.join(" ")]).toEqual([false, expect.stringContaining("InstructionNotBuilt")]);
    expect(devnet([dataWith(s.record, 1, 5)]).trusted).toBe(false);
    expect(devnet([dataWith(s.record, 4, 1)]).trusted).toBe(false); // `at`, not zero
    expect(devnet([dataWith(s.resolve, 1, 1)]).trusted).toBe(false); // a radius
    expect(devnet([withExtra(s.release, { address: s.a, role: AccountRole.READONLY })]).trusted).toBe(false);
  });

  test("a re-read's extra proofs: only on a campaign read as kind 19, read-only, at most four", async () => {
    const s = await setUp();
    const cake = await P.cakePda(s.campaign);
    const proofs = [s.a, s.b, s.a, s.b];
    const ix = await T.buildRereadCampaign({ campaign: s.campaign, metricAccount: cake, extraProofs: proofs });
    const kind19 = new Map([[s.campaign as string, { kind: ReaderKind.CakeAnswer } as Campaign]]);
    const priced = new Map([[s.campaign as string, { kind: ReaderKind.PriceTouch } as Campaign]]);
    expect(devnet([ix], kind19).trusted).toBe(true);
    expect(devnet([ix], kind19).items[0]!.text).toContain(`further price records proven by ${proofs.join(", ")}`);
    expect(devnet([ix], priced).trusted).toBe(false);
    expect(devnet([ix]).trusted).toBe(false);
    const five = withExtra(ix, { address: s.a, role: AccountRole.READONLY });
    expect(devnet([five], kind19).trusted).toBe(false);
    const writable = withExtra(
      { ...ix, accounts: (ix.accounts ?? []).slice(0, -1) },
      {
        address: s.b,
        role: AccountRole.WRITABLE,
      },
    );
    expect(devnet([writable], kind19).trusted).toBe(false);
    const plain = await T.buildRereadCampaign({ campaign: s.campaign, metricAccount: cake });
    expect(devnet([plain], priced).trusted).toBe(true);
  });
});
