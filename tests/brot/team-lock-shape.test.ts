/**
 * Purpose: the team-act lock's slot, attacked by shape (Sprint 58 fix round, the red team's cases): the signer's Entry passed writable
 *          is still read as an entry (6411); an act in the old five-account shape, or with the Entry appended after the program,
 *          is refused; a program-owned account with another tag, or an account another program owns with an Entry's bytes, at a clean
 *          key's Entry PDA is no entry and blocks nothing. Each test has its own campaign and starts with the barred key refused, so on the
 *          pre-lock binary (`LOCK_BASE_SO`, tests/brot/team-lock-kit.ts) every one fails because the barred act succeeds. Runs after the
 *          SBF build; the mainnet binary too when it is built.
 * Version: 0.1.0
 * Sprint:  58 (lane qp, fix round)
 */
import { describe, expect, test } from "bun:test";
import { AccountRole, lamports, type Address, type Instruction, type KeyPairSigner } from "@solana/kit";

import { ContestStage, entryAddress } from "@brot/sdk/read";
import { buildTeamConfirmResult, buildTeamOpenContest, buildTeamVoidCampaign } from "@brot/sdk/tx";

import * as P from "./program";
import { readCampaign, readEntry } from "./flows";
import { accountData, expectError, expectOk, send } from "./setup";
import { CLUSTERS, asBuilt, inWorld, lockWorld, type Cluster, type LockWorld } from "./team-lock-kit";

const NOTE = new Uint8Array(32).fill(3);
const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" as Address;
const ENTRY_LEN = 192n;
const JOIN_TAG = 5; // `AccountTag::Join`, which the kit's `AccountTag` does not list

const worlds = new Map<Cluster, Promise<{ w: LockWorld; c: Address[]; special: Record<string, Address> }>>();
/** One world per binary: four SOL campaigns in review with a plain entry of `barred`, and one each with its seeder and its voucher entry. */
const worldOf = (cluster: Cluster) => {
  if (!worlds.has(cluster))
    worlds.set(
      cluster,
      inWorld(cluster, async () => {
        const { w, opened, special } = await lockWorld(cluster, { SOL: 4, USDC: 0 }, undefined, ["seeder", "voucher"]);
        return { w, c: opened.SOL, special };
      }),
    );
  return worlds.get(cluster)!;
};

const acts = (who: KeyPairSigner, campaign: Address) => [
  buildTeamConfirmResult({ teamMember: who, campaign }),
  buildTeamVoidCampaign({ teamMember: who, campaign, reason: P.VoidReason.TeamOutsideCause, noteHash: NOTE }),
  buildTeamOpenContest({ teamMember: who, campaign, stage: ContestStage.Stage1 }),
];
const inReview = (w: LockWorld, campaign: Address) => readCampaign(w, campaign).status === P.Status.InReview;
/** The barred key's confirm is refused by the lock and the campaign stays as it was. */
const barredRefused = async (w: LockWorld, campaign: Address) => {
  const [confirm] = await Promise.all(acts(w.barred, campaign));
  expectError(await send(w, [asBuilt(w.cluster, confirm!)]), "TeamKeyHoldsEntry");
  expect(inReview(w, campaign)).toBe(true);
};
/** `address` holds `data` for `owner`, as no instruction of the program could have left it. */
const plant = (w: LockWorld, address: Address, owner: Address, data: Uint8Array) =>
  w.client.svm.setAccount({
    address,
    lamports: lamports(10_000_000n),
    programAddress: owner,
    data,
    executable: false,
    space: ENTRY_LEN,
  });

for (const [cluster, built] of CLUSTERS) {
  describe.skipIf(!built)(`the team-act lock's slot, by shape, on the ${cluster} binary`, () => {
    test("the barred key's own Entry passed writable is still an entry: 6411 on every act", async () => {
      const { w, c } = await worldOf(cluster);
      for (const built of await Promise.all(acts(w.barred, c[0]!))) {
        const accounts = built.accounts!.map((m, i) => (i === 3 ? { ...m, role: AccountRole.WRITABLE } : m));
        expectError(await send(w, [asBuilt(w.cluster, { ...built, accounts })]), "TeamKeyHoldsEntry");
        expect(inReview(w, c[0]!)).toBe(true);
      }
    });

    test("the old five-account shape, and the Entry appended after the program, are refused; the campaign stays in review", async () => {
      const { w, c } = await worldOf(cluster);
      const [confirm] = await Promise.all(acts(w.barred, c[1]!));
      const five: Instruction = { ...confirm!, accounts: confirm!.accounts!.filter((_, i) => i !== 3) };
      const refused = await send(w, [five]);
      if (refused.ok) throw new Error("expected NotEnoughAccountKeys, but the transaction succeeded");
      expect(refused.error).toContain("NotEnoughAccountKeys");
      const tail: Instruction = { ...five, accounts: [...five.accounts!, confirm!.accounts![3]!] };
      expectError(await send(w, [tail]), "WrongEventAuthority");
      expect(inReview(w, c[1]!)).toBe(true);
    });

    test("an entry made as a seeder, or with a voucher, is an entry: the key named to the team afterwards is refused 6411 on every act", async () => {
      const { w, special } = await worldOf(cluster);
      for (const kind of ["seeder", "voucher"] as const) {
        const flag = kind === "seeder" ? P.ENTRY_FLAG.Seeder : P.ENTRY_FLAG.Voucher;
        expect(Number((await readEntry(w, special[kind]!, w.barred.address)).flags) & Number(flag)).not.toBe(0);
        for (const built of await Promise.all(acts(w.barred, special[kind]!))) {
          expectError(await send(w, [asBuilt(w.cluster, built)]), "TeamKeyHoldsEntry");
          expect(inReview(w, special[kind]!)).toBe(true);
        }
      }
    });

    test("at a clean key's Entry PDA, a program-owned account with a Join's tag, or another program's account with an Entry's bytes, blocks nothing", async () => {
      const { w, c } = await worldOf(cluster);
      await barredRefused(w, c[2]!);
      await barredRefused(w, c[3]!);
      const join = new Uint8Array(Number(ENTRY_LEN));
      [join[0], join[1]] = [JOIN_TAG, 2];
      plant(w, await entryAddress(c[2]!, w.clear.address), P.PROGRAM_ID, join);
      expectOk(
        await send(w, [asBuilt(w.cluster, await buildTeamConfirmResult({ teamMember: w.clear, campaign: c[2]! }))]),
      );
      const entry = new Uint8Array(accountData(w, await entryAddress(c[3]!, w.barred.address)));
      plant(w, await entryAddress(c[3]!, w.spare.address), TOKEN_PROGRAM, entry);
      expectOk(
        await send(w, [asBuilt(w.cluster, await buildTeamConfirmResult({ teamMember: w.spare, campaign: c[3]! }))]),
      );
      expect(inReview(w, c[2]!) || inReview(w, c[3]!)).toBe(false);
    });
  });
}
