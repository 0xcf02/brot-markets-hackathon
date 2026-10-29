/**
 * Purpose: the site's v5 acts against the program (Sprint 34), each prepared the way the page prepares it and signed by
 *          a test wallet through the fake RPC over LiteSVM: a creator's cancel before the first entry (site-act.ts with
 *          the SDK's builder; a stranger's cancel refused at the simulation, never signable), an added prize through
 *          `prepareSponsorPrize` in the sheet's shape (`sponsorAct`), an entry with Turbo through `prepareJoin({ turbo })`
 *          whose debit carries the surcharge and whose `EntryAdded` the activity reads with its TURBO flag, and the
 *          estimate counting the added prize's pot part in R. Filter: `bun test tests/ -t "site v5 acts"`.
 * Version: 0.1.0
 * Sprint:  34 (the site for v5)
 */
import { afterEach, describe, expect, test } from "bun:test";
import { address, createNoopSigner, createSolanaRpc } from "@solana/kit";
import { decodeCampaign, JOIN_FLAGS, prizeSponsorAddress, Status } from "@brot/sdk/read";
import { buildCreatorCancelCampaign, prepareSponsorPrize } from "@brot/sdk/tx";

import { prepareSiteAct, sponsorAct, walletTransactionOf } from "../../app/features/act/site-act";
import { readActivity } from "../../app/features/campaign-page/activity";
import { flagContextOf } from "../../app/features/campaign-page/flags";
import { listSponsors } from "../../app/features/campaign-page/v5-reads";
import { estimateEntry } from "../../app/features/entry/estimate";
import { handToWallet, pendingOf, prepareEntry } from "../../app/features/entry/submit";
import { openedCampaign } from "../brot/flows";
import { openingWorld } from "../brot/opening";
import * as P from "../brot/program";
import { fundedWallet } from "../brot/setup";
import { ready } from "../sdk/prepared";
import { startFakeChain, type FakeChain } from "./fake-chain";
import { inputsOf, memoryStore, rawOf, testWallet } from "./support";

let chain: FakeChain | null = null;
afterEach(() => chain?.close());

describe("site v5 acts", () => {
  test("the creator cancels before the first entry; a stranger's cancel never reaches the wallet", async () => {
    const w = await openingWorld();
    const { campaign } = await openedCampaign(w, w.creator);
    chain = startFakeChain(w);
    const rpc = createSolanaRpc(chain.url);
    const account = decodeCampaign(rawOf(w, campaign));
    const stranger = await fundedWallet(w);
    const refused = await prepareSiteAct({
      rpc,
      wallet: stranger.address,
      deploySlot: undefined,
      build: (canceller) => buildCreatorCancelCampaign({ canceller, campaign }),
    });
    expect(refused.ok).toBe(false);
    expect(refused.simulation.errorName).toBe("NotCreator");
    const act = await prepareSiteAct({
      rpc,
      wallet: w.creator.address,
      deploySlot: undefined,
      build: (canceller) => buildCreatorCancelCampaign({ canceller, campaign }),
      campaign: { address: campaign, account },
    });
    expect(act.trusted).toBe(true);
    expect(act.ok).toBe(true);
    expect(act.lines.length).toBeGreaterThan(0);
    await testWallet(w.creator, chain.url)(walletTransactionOf(act));
    expect(decodeCampaign(rawOf(w, campaign)).status).toBe(Status.Settled);
  });

  test("a build that names no deploy never signs", async () => {
    const w = await openingWorld();
    const { campaign } = await openedCampaign(w, w.creator);
    chain = startFakeChain(w);
    const attempt = prepareSiteAct({
      rpc: createSolanaRpc(chain.url),
      wallet: w.creator.address,
      deploySlot: null,
      build: (canceller) => buildCreatorCancelCampaign({ canceller, campaign }),
    });
    await expect(attempt).rejects.toThrow("never signs");
  });

  test("a sponsor adds a prize within the limits; the estimate then counts its pot part in R", async () => {
    const w = await openingWorld();
    const { campaign } = await openedCampaign(w, w.creator);
    chain = startFakeChain(w);
    const rpc = createSolanaRpc(chain.url);
    const before = await inputsOf(w, campaign);
    const sponsor = await fundedWallet(w, 1_000n);
    const usd = before.config.limits.sponsorMinUsd;
    const p = await prepareSponsorPrize({ rpc, sponsor: createNoopSigner(sponsor.address), campaign, usd });
    if (!p.ok) throw new Error(`not ready: ${p.stage}`);
    const act = sponsorAct(p, undefined);
    expect(act.ok).toBe(true);
    // The most counts the PrizeSponsor's rent, said apart, and the act keeps its blockhash's last height for the sign.
    expect([act.lamportsAtMost, act.rents]).toEqual([p.debit.maxTotal, p.debit.rent]);
    expect(act.lastValidBlockHeight).not.toBeNull();
    await testWallet(sponsor, chain.url)(walletTransactionOf(act));
    const after = await inputsOf(w, campaign);
    expect(after.campaign.sponsorPrizeLamports).toBeGreaterThan(0n);
    expect(after.campaign.sponsorsCount).toBe(1);
    // A YES entry facing a NO pot: R grows by the added prize's pot part, so the YES return grows too.
    const pot = (i: typeof after) => ({ ...i, campaign: { ...i.campaign, poolYes: 0n, poolNo: 5n * P.SOL } });
    const was = estimateEntry(pot(before), "yes", P.SOL);
    const now = estimateEntry(pot(after), "yes", P.SOL);
    if (!was.ok || !now.ok) throw new Error("no estimate");
    expect(now.returns).toBeGreaterThan(was.returns);
    // The badge's list (v5-reads.ts): one kind's size and tag, and the campaign at the header's offset 3, decoded again.
    const at = await prizeSponsorAddress(campaign, sponsor.address);
    const raw = rawOf(w, at);
    const asked: unknown[] = [];
    const stub = {
      getProgramAccounts: (_: unknown, config: { filters: unknown[] }) => (
        asked.push(config.filters),
        {
          send: async () => [
            { pubkey: at, account: { owner: raw.owner, data: [Buffer.from(raw.data).toString("base64"), "base64"] } },
          ],
        }
      ),
    } as unknown as Parameters<typeof listSponsors>[0];
    const listed = await listSponsors(stub, campaign);
    expect(listed.map((s) => [s.sponsor, s.campaign])).toEqual([[sponsor.address, campaign]]);
    expect(JSON.stringify(asked[0], (_, v) => (typeof v === "bigint" ? v.toString() : v))).toContain('"offset":"3"');
    const flags = flagContextOf(
      after.campaign,
      after.config,
      listed.map((s) => s.sponsor),
    );
    expect(flags.sponsors.has(sponsor.address)).toBe(true);
  });

  test("an entry with Turbo pays its surcharge on top, and the activity reads its TURBO flag", async () => {
    const w = await openingWorld();
    const { campaign } = await openedCampaign(w, w.creator);
    chain = startFakeChain(w);
    const rpc = createSolanaRpc(chain.url);
    const baker = await fundedWallet(w);
    const choice = {
      campaign: campaign as string,
      baker: baker.address as string,
      side: "yes" as const,
      amount: P.SOL,
      turbo: true,
    };
    const prepared = ready(await prepareEntry({ rpc, ...choice }));
    const c = decodeCampaign(rawOf(w, campaign));
    expect(prepared.debit.turbo).toBe((P.SOL * BigInt(c.turboSurchargeBps)) / 10_000n);
    const outcome = await handToWallet({
      rpc,
      ready: prepared,
      pending: pendingOf(prepared, choice),
      send: testWallet(baker, chain.url),
      store: memoryStore(),
    });
    expect(outcome.kind).toBe("landed");
    expect(pendingOf(prepared, choice).turbo).toBe(true);
    const items = await readActivity(rpc, campaign);
    const mine = items.find((i) => i.baker === baker.address);
    expect(mine?.turbo).toBe(prepared.debit.turbo);
    expect((mine!.flags & JOIN_FLAGS.turbo) !== 0).toBe(true);
    expect(decodeCampaign(rawOf(w, address(campaign))).turboYes).toBe(prepared.debit.turbo);
  });
});
