/**
 * Purpose: the A-3 preparations of a join and a sealed entry on an R3 campaign (the delta red team's D-3, Sprint 55's train fix round), through the
 *          fake RPC over LiteSVM and the devnet binary: told the cluster is devnet, both come back `ok` (the summary trusts the rules account the
 *          builder put first in the tail, the simulation passes) for a wallet that is not the poster; given no cluster, or mainnet's, each throws before
 *          building, with the reason; the poster is refused at the check as ever; a join that is not R3 is prepared with or without the cluster, on
 *          mainnet's too, and says the same; D-4: `checkSealedEntry` on an R3 campaign without `ledgerRules` says `posterUnchecked`, as `checkJoin` does. Needs the SBF build. Filter: `bun test tests/ -t "R3 preparations"`.
 * Version: 0.1.0
 * Sprint:  55 (the train fix round)
 */
import { afterEach, describe, expect, test } from "bun:test";
import { createSolanaRpc, generateKeyPairSigner, lamports } from "@solana/kit";

import { decodeCampaign, decodeGlobalConfig, checkSealedEntry, SOL_USD_ACCOUNT, Side } from "@brot/sdk/read";
import { prepareJoin, prepareSealedEntry } from "@brot/sdk/tx";

import { openCake } from "../brot/questions-cake-flow";
import { Format, onGrid, Source, type CakeAsk } from "../brot/questions-cake-kit";
import * as P from "../brot/program";
import { ask, ledgerWorld, openLedger } from "../brot/questions-ledger-kit";
import { expectOk, now, type World } from "../brot/setup";
import { startFakeRpc, type FakeRpc } from "./fake-rpc";
import { ready } from "./prepared";
import { rawOf } from "../site/support";

let rpc: FakeRpc | null = null;
afterEach(() => rpc?.close());
const fund = (w: World, who: { address: string }) =>
  w.client.svm.airdrop(who.address as never, lamports(10_000n * P.SOL));

async function r3() {
  const { w, poster } = await ledgerWorld();
  const o = await openLedger(w, ask(112, w, []));
  expectOk(o.sent);
  rpc = startFakeRpc(w);
  const baker = await generateKeyPairSigner();
  fund(w, baker);
  fund(w, poster);
  const client = createSolanaRpc(rpc.url);
  const join = (who: typeof baker, extra = {}) =>
    prepareJoin({ rpc: client, baker: who, campaign: o.campaign, side: Side.Yes, amount: P.SOL, ...extra });
  const sealed = (who: typeof baker, extra = {}) =>
    prepareSealedEntry({ rpc: client, sponsor: who, campaign: o.campaign, side: Side.Yes, entryUsd: 500n, ...extra });
  return { w, poster, baker, join, sealed, campaign: o.campaign as string };
}

describe("R3 preparations: a join and a sealed entry are told the cluster", () => {
  test("told devnet, a non-poster's join and sealed entry are ok, their summaries trusted", async () => {
    const { baker, join, sealed } = await r3();
    const j = ready(await join(baker, { cluster: "devnet" }));
    expect([j.summary.trusted, j.simulation.ok]).toEqual([true, true]);
    const s = await sealed(baker, { cluster: "devnet" });
    if (!s.ok) throw new Error(`sealed not ready at the ${s.stage}`);
    expect([s.summary.trusted, s.simulation.ok]).toEqual([true, true]);
  });

  test("with no cluster, or mainnet's, each is refused before anything is built, with the reason", async () => {
    const { baker, join, sealed } = await r3();
    await expect(join(baker)).rejects.toThrow(/R3 question.*told the cluster/);
    await expect(sealed(baker)).rejects.toThrow(/R3 question.*told the cluster/);
    await expect(join(baker, { cluster: "mainnet" })).rejects.toThrow(
      /only the devnet build has.*not prepared for mainnet/,
    );
    await expect(sealed(baker, { cluster: "mainnet" })).rejects.toThrow(/not prepared for mainnet/);
  });

  test("the poster is refused at the check, told devnet", async () => {
    const { poster, join, sealed } = await r3();
    for (const prepared of [await join(poster, { cluster: "devnet" }), await sealed(poster, { cluster: "devnet" })])
      expect(!prepared.ok && prepared.stage === "check" && prepared.check.refusal.errorName).toBe("OperatorCannotJoin");
  });
});

describe("R3 preparations: a join that is not R3 is unchanged", () => {
  test("a price duel (kind 19 without the ledger flag): ok with no cluster, mainnet's or devnet's, the same words", async () => {
    const { w } = await ledgerWorld();
    const duel: CakeAsk = {
      format: Format.Duel,
      subjects: [
        { source: Source.PythPrice, group: 0, feed: "SOL" },
        { source: Source.PythPrice, group: 1, feed: "ETH" },
      ],
      deadlineAt: onGrid(now(w.client) + 7n * P.DAY),
    };
    const o = await openCake(w, duel, "house");
    expectOk(o.sent);
    const baker = await generateKeyPairSigner();
    fund(w, baker);
    rpc = startFakeRpc(w);
    const client = createSolanaRpc(rpc.url);
    const lines = async (extra: object) => {
      const p = ready(
        await prepareJoin({ rpc: client, baker, campaign: o.campaign, side: Side.Yes, amount: P.SOL, ...extra }),
      );
      expect(p.summary.trusted).toBe(true);
      return p.summary.lines;
    };
    const bare = await lines({});
    expect(await lines({ cluster: "mainnet" })).toEqual(bare);
    expect(await lines({ cluster: "devnet" })).toEqual(bare);
  });
});

describe("R3 preparations: the sealed preview says when it did not check the poster (D-4)", () => {
  test("no ledgerRules given: ok with posterUnchecked; given: ok without it; the poster's refusal is kept", async () => {
    const { w, poster, baker, campaign } = await r3();
    const row = (at: string) => rawOf(w, at as never);
    const stored = decodeCampaign(row(campaign));
    const clock = w.client.svm.getClock();
    const input = {
      ...{ campaignAddress: campaign as never, campaign: stored, config: decodeGlobalConfig(row(await P.configPda())) },
      ...{ sponsor: baker.address, entry: null, sealedFee: null, metric: row(stored.metricAccount) },
      ...{ solUsd: row(SOL_USD_ACCOUNT), side: Side.Yes, entryUsd: 500n, maxLamports: 100n * P.SOL },
      chain: { unixTimestamp: clock.unixTimestamp, slot: clock.slot, epoch: clock.epoch },
    };
    const rules = row(await P.ledgerRulesPda());
    const bare = checkSealedEntry(input);
    expect(bare.ok && bare.posterUnchecked).toBe(true);
    const checked = checkSealedEntry({ ...input, ledgerRules: rules });
    expect(checked.ok && checked.posterUnchecked).toBeUndefined();
    const barred = checkSealedEntry({ ...input, sponsor: poster.address, ledgerRules: rules });
    expect(!barred.ok && barred.refusal.errorName).toBe("OperatorCannotJoin");
  });
});
