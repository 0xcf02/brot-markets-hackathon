/**
 * Purpose: the team-act lock on the binary (Sprint 58 [FD 2026-12-06, "registrar como regra de operação agora no modelo de ameaças e
 *          colocar a trava no programa na Sprint 58."]): a wallet that joined a campaign and was named to the team afterwards confirms,
 *          voids or contests nothing in it. `team_confirm_result`, `team_void_campaign` and `team_open_contest` (stage 1 and stage 2)
 *          refuse it with `TeamKeyHoldsEntry` (6411) in a SOL campaign and in a USDC one, on the devnet binary and on the mainnet
 *          one, and the campaign's and the config's bytes do not change. The controls: a team key with no entry confirms, voids and
 *          contests the same campaigns, one the barred key holds an entry in; a funded address the System Program owns at a key's
 *          Entry PDA is no entry; an address in the slot that is not the signer's own PDA is `PdaMismatch`, whatever it holds; the
 *          lock comes before the window's rule (a barred key on a settled campaign is refused by the lock); the lock is per campaign (the
 *          barred key acts on campaigns where it holds no entry); the slot's shape is `team-lock-shape.test.ts`. `LOCK_BASE_SO` runs
 *          the same file against the binary before the lock, where every barred act succeeds and these tests fail
 *          (tests/brot/team-lock-kit.ts). Runs after the SBF build.
 * Version: 0.2.0 (Sprint 58 fix round: one campaign per test, the per-campaign test; 0.1.0)
 * Sprint:  58 (lane qp)
 */
import { describe, expect, test } from "bun:test";
import { lamports, type Address, type KeyPairSigner } from "@solana/kit";

import { ContestStage, entryAddress } from "@brot/sdk/read";
import { buildTeamConfirmResult, buildTeamOpenContest, buildTeamVoidCampaign } from "@brot/sdk/tx";

import * as IS from "./instructions-settlement";
import * as P from "./program";
import { readCampaign } from "./flows";
import { anyAddress } from "./resolve-support";
import { accountData, expectError, expectOk, send, type Sent } from "./setup";
import {
  CLUSTERS,
  CURRENCIES,
  asBuilt,
  inWorld,
  lockWorld,
  type Cluster,
  type Currency,
  type LockWorld,
} from "./team-lock-kit";

const NOTE = new Uint8Array(32).fill(3);
const REASON = P.VoidReason.TeamOutsideCause;

type Opened = Record<Currency, Address[]>;
const worlds = new Map<Cluster, Promise<{ w: LockWorld; opened: Opened; unheld: Opened }>>();
/**
 * One world per binary, built once. `barred` holds an entry in `opened`: 0 is the contest's campaign, 1 the confirm's, 2 the void's,
 * 3 the wrong-address test's, 4 the per-campaign test's refusal. It holds none in `unheld`: 0 the contest's, 1 the confirm's, 2 the
 * void's. Every test that can change a campaign has its own, so on the pre-lock binary (where the barred act succeeds and settles it)
 * no test sees what another did.
 */
const worldOf = (cluster: Cluster) => {
  if (!worlds.has(cluster))
    worlds.set(
      cluster,
      inWorld(cluster, () => lockWorld(cluster, { SOL: 5, USDC: 5 }, { SOL: 3, USDC: 3 })),
    );
  return worlds.get(cluster)!;
};

const acts = {
  confirm: (who: KeyPairSigner, campaign: Address) => buildTeamConfirmResult({ teamMember: who, campaign }),
  void: (who: KeyPairSigner, campaign: Address) =>
    buildTeamVoidCampaign({ teamMember: who, campaign, reason: REASON, noteHash: NOTE }),
  contest: (who: KeyPairSigner, campaign: Address) =>
    buildTeamOpenContest({ teamMember: who, campaign, stage: ContestStage.Stage1 }),
  escalate: (who: KeyPairSigner, campaign: Address) =>
    buildTeamOpenContest({ teamMember: who, campaign, stage: ContestStage.Stage2 }),
};
type Act = keyof typeof acts;

const act = async (w: LockWorld, name: Act, who: KeyPairSigner, campaign: Address): Promise<Sent> =>
  send(w, [asBuilt(w.cluster, await acts[name](who, campaign))]);
const bytes = (w: LockWorld, address: Address) => Buffer.from(accountData(w, address)).toString("hex");

/** `name` by the barred key is refused with the lock's error and neither the campaign nor the config changes. */
async function barredRefused(w: LockWorld, name: Act, campaign: Address) {
  const config = await P.configPda();
  const before = [bytes(w, campaign), bytes(w, config)];
  expectError(await act(w, name, w.barred, campaign), "TeamKeyHoldsEntry");
  expect([bytes(w, campaign), bytes(w, config)]).toEqual(before);
}

for (const [cluster, built] of CLUSTERS) {
  describe.skipIf(!built)(`the team-act lock on the ${cluster} binary`, () => {
    for (const currency of CURRENCIES) {
      const at = async (i: number) => {
        const { w, opened } = await worldOf(cluster);
        return { w, campaign: opened[currency][i]! };
      };

      test(`on the ${cluster} binary, ${currency}: the barred key contests, escalates, confirms and voids nothing; a team key with no entry contests and escalates it`, async () => {
        const { w, campaign } = await at(0);
        for (const name of ["confirm", "void", "contest"] as const) await barredRefused(w, name, campaign);
        expect(readCampaign(w, campaign).status).toBe(P.Status.InReview);
        // The key with no entry opens stage 1 on the campaign the barred key holds an entry in; the barred key cannot escalate it.
        const opened = expectOk(await act(w, "contest", w.clear, campaign));
        expect(opened.events.map((e) => e.name)).toEqual(["ContestOpened"]);
        await barredRefused(w, "escalate", campaign);
        await barredRefused(w, "contest", campaign);
        expect(readCampaign(w, campaign)).toMatchObject({ status: P.Status.Contested, contest_stage: 1 });
        expectOk(await act(w, "escalate", w.clear, campaign));
        expect(readCampaign(w, campaign)).toMatchObject({ status: P.Status.Contested, contest_stage: 2 });
      });

      test(`on the ${cluster} binary, ${currency}: an address in the slot that is not the signer's own Entry PDA is refused, whatever it holds`, async () => {
        const { w, opened } = await worldOf(cluster);
        const campaign = opened[currency][3]!;
        const config = await P.configPda();
        const wrong: [string, Address][] = [
          ["a made-up address", await anyAddress()],
          ["another team key's Entry PDA", await entryAddress(campaign, w.clear.address)],
          ["the signer's own Entry in another campaign", await entryAddress(opened[currency][2]!, w.barred.address)],
        ];
        for (const [label, entry] of wrong) {
          const raw = [
            await IS.teamConfirmResultIx(w.barred, config, campaign, entry),
            await IS.teamVoidCampaignIx(w.barred, config, campaign, { reason: REASON, noteHash: NOTE }, entry),
            await IS.teamOpenContestIx(w.barred, config, campaign, 1, entry),
          ];
          for (const ix of raw) {
            const before = bytes(w, campaign);
            expect([label, expectRefusedAs(await send(w, [asBuilt(w.cluster, ix)]), "PdaMismatch")]).toEqual([
              label,
              true,
            ]);
            expect(bytes(w, campaign)).toBe(before);
          }
        }
      });

      test(`on the ${cluster} binary, ${currency}: confirm: the barred key is refused; a key whose Entry PDA a stranger funded is no holder and confirms`, async () => {
        const { w, campaign } = await at(1);
        await barredRefused(w, "confirm", campaign);
        const funded = await entryAddress(campaign, w.spare.address);
        w.client.svm.airdrop(funded, lamports(5n * P.SOL));
        const sent = expectOk(await act(w, "confirm", w.spare, campaign));
        expect(sent.events.map((e) => e.name)).toEqual(["ResultConfirmed", "CampaignFinalized"]);
        expect(readCampaign(w, campaign).status).not.toBe(P.Status.InReview);
      });

      test(`on the ${cluster} binary, ${currency}: void: the barred key is refused, before the window's rule too; a team key with no entry voids`, async () => {
        const { w, campaign } = await at(2);
        await barredRefused(w, "void", campaign);
        const sent = expectOk(await act(w, "void", w.clear, campaign));
        expect(sent.events.map((e) => e.name)).toEqual(["CampaignVoided", "CampaignFinalized"]);
        // The campaign is no longer in review: a barred key is refused by the lock, not by the window's rule.
        for (const name of ["confirm", "void", "contest", "escalate"] as const) await barredRefused(w, name, campaign);
      });

      test(`on the ${cluster} binary, ${currency}: the lock is per campaign: the barred key acts on a campaign where it holds no entry`, async () => {
        const { w, opened, unheld } = await worldOf(cluster);
        await barredRefused(w, "void", opened[currency][4]!);
        const [contested, confirmed, voided] = unheld[currency] as [Address, Address, Address];
        expectOk(await act(w, "contest", w.barred, contested));
        expectOk(await act(w, "escalate", w.barred, contested));
        expect(readCampaign(w, contested)).toMatchObject({ status: P.Status.Contested, contest_stage: 2 });
        expectOk(await act(w, "confirm", w.barred, confirmed));
        expect(readCampaign(w, confirmed).status).not.toBe(P.Status.InReview);
        expectOk(await act(w, "void", w.barred, voided));
        expect(readCampaign(w, voided).status).not.toBe(P.Status.InReview);
      });
    }
  });
}

/** The send failed with the program's error `name`. */
function expectRefusedAs(sent: Sent, name: Parameters<typeof expectError>[1]): boolean {
  expectError(sent, name);
  return true;
}
