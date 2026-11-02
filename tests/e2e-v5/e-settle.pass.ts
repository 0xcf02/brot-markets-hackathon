/**
 * Purpose: resolution, the team's window and the settlement (flows document §3.2, §3.7, §5.9, §5.13; Sprint 36 lane
 *          s36b), with the keeper service doing what the flows give it: the Batch's mint burned below its target, so
 *          the keeper resolves it YES at once; the clock past every deadline, so it resolves the others NO; a team key
 *          confirms the Batch, another voids the Bakery, another contests the KOL's Loaf, re-read after stage 1 by
 *          scripts/team (each as a team member runs it); the Loaf finalized after its window by the SDK (any wallet may).
 *          Then what each wallet is owed is read from the SDK's math, the keeper is handed the settlement, and once every
 *          campaign is closed each wallet's change must equal what it was owed, to the lamport, and what left the
 *          campaigns must equal what the wallets and the fee recipient received.
 * Version: 0.1.0
 * Sprint:  36 (pre-beta verification), lane s36b
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { test } from "@playwright/test";
import {
  decodeEntry,
  decodeJoin,
  decodePrizeSponsor,
  feeVaultAddress,
  Outcome,
  PROGRAM_ID,
  Status,
  SYSTEM_PROGRAM_ID,
  vaultAddress,
} from "@brot/sdk/read";

import { setAccount } from "../../scripts/validator/surfnet";

import { programAccounts } from "../../scripts/surfpool/switches-ledger";
import { balance } from "../../scripts/validator/rpc";
import { addr, DIR, keeperMode, now, record, remember, rpc, state, step, travel, world, writeSupply } from "./kit";
import { balances, money, owedBy, readCampaign } from "./money";
import { TARGET } from "./open-flow";
import { shoot } from "./shoot";
import { closed, finalize, teamScript, waitFor } from "./team";

const J = "resolution and settlement";
const NAMES = ["loaf", "batch", "bakery", "kolLoaf", "cancelled"];
const live = () => NAMES.filter((n) => state()[n]).map((n) => ({ name: n, ...state()[n] }));

async function shots(page: import("@playwright/test").Page, label: string) {
  for (const c of live()) {
    await page.goto(`/c/${c.id}`);
    await page.waitForTimeout(3_000);
    await shoot(page, J, `${c.name} ${label}`);
  }
}

/** Every program account of `set`'s campaigns, in lamports (campaign, vault, marker, entries, joins, prizes). */
async function heldBy(set: Set<string>): Promise<bigint> {
  let sum = 0n;
  const raw = (data: Uint8Array) => ({ owner: PROGRAM_ID, data });
  for (const a of await programAccounts({ rpc } as never)) {
    if (a.tag === "campaign" && set.has(a.address)) {
      const c = (await readCampaign(a.address))!;
      sum += a.lamports + (await balance(rpc, c.question)) + (await balance(rpc, await vaultAddress(a.address)));
    } else if (a.tag === "entry" && set.has(decodeEntry(raw(a.data)).campaign)) sum += a.lamports;
    else if (a.tag === "join" && set.has(decodeJoin(raw(a.data)).campaign)) sum += a.lamports;
    else if (a.tag === "prizeSponsor" && set.has(decodePrizeSponsor(raw(a.data)).campaign)) sum += a.lamports;
  }
  return sum;
}

test("resolution, the team's window, the settlement and every wallet's money", async ({ page }) => {
  test.setTimeout(1_200_000);
  const s = state();
  await step(J, "the Batch's mint burned: the keeper resolves it YES", async () => {
    await writeSupply(s.batch.mint, TARGET - 1n);
    return waitFor(s.batch.address, [Status.InReview]);
  });
  await step("5.9 team member", "team1 confirms the Batch inside its window (scripts/team/confirm.ts)", async () =>
    teamScript("team1", "confirm", [s.batch.address]),
  );
  await step(J, "the Bakery's mint made unreadable before its deadline (a void by the reader)", async () => {
    await setAccount(rpc, s.bakery.mint, { lamports: 1_000_000n, data: new Uint8Array(0), owner: SYSTEM_PROGRAM_ID });
  });
  await step(J, "past every deadline: the keeper resolves the Loafs NO and voids the Bakery", async () => {
    let deadline = 0n;
    for (const c of live()) {
      const at = (await readCampaign(c.address))?.deadlineAt ?? 0n;
      if (at > deadline) deadline = at;
    }
    await travel(deadline + 120n);
    const out = [];
    for (const n of ["loaf", "bakery", "kolLoaf"]) {
      if (!s[n]) continue;
      const status = await waitFor(s[n].address, [Status.InReview, Status.Settling]);
      out.push(`${n} ${status} outcome ${Outcome[(await readCampaign(s[n].address))!.outcome]}`);
    }
    return out.join(", ");
  });
  await shots(page, "in review");
  const note = join(DIR, "void-note.md");
  writeFileSync(note, "Local pre-beta pass: the cause of a test campaign's void.\n");
  await step("5.9 team member", "team2 records the Bakery's void cause (scripts/team/void.ts)", async () =>
    teamScript("team2", "void", [s.bakery.address, "--reason", "TeamOutsideCause", "--note", note]),
  );
  await step("5.9 team member", "team1 contests the KOL's Loaf (scripts/team/contest.ts)", async () =>
    teamScript("team1", "contest", [s.kolLoaf.address]),
  );
  await step(J, "past the windows: the Loaf finalized, the contest re-read after stage 1", async () => {
    const loaf = (await readCampaign(s.loaf.address))!;
    const kol = s.kolLoaf ? (await readCampaign(s.kolLoaf.address))! : loaf;
    const until = [
      loaf.reviewEndsAt,
      kol.contestEndsAt,
      (await readCampaign(s.bakery.address))?.reviewEndsAt ?? 0n,
    ].reduce((m, x) => (x > m ? x : m), 0n);
    await travel(until + 10n);
    await finalize(s.loaf.address);
    if (s.kolLoaf) teamScript("team2", "reread", [s.kolLoaf.address]);
    const out = [];
    for (const n of NAMES) if (s[n]) out.push(`${n} ${await waitFor(s[n].address, [Status.Settling, Status.Settled])}`);
    return out.join(", ");
  });
  await shots(page, "finalized");
  const set = live().map((c) => c.address);
  const owed = await owedBy(set);
  const wallets = Object.keys(world.addresses).filter((n) => !["keeper", "house-opener", "house-mint"].includes(n));
  const before = await balances(wallets.map(addr));
  const held = await heldBy(new Set(set));
  const feeVault = await feeVaultAddress();
  const fvBefore = await balance(rpc, feeVault);
  remember("owed", Object.fromEntries([...owed].map(([k, v]) => [k, String(v)])));
  await step(J, "the keeper settles and closes every campaign", async () => {
    await keeperMode("settle");
    for (const c of live()) await waitFor(c.address, [], 600_000, true);
    return `closed at chain time ${await now()}`;
  });
  // The sweep follows the closes: up to two minutes for the fee vault to reach the fee recipient.
  for (let i = 0; i < 24 && (await balance(rpc, addr("fee-recipient"))) === before.get(addr("fee-recipient")); i++)
    await new Promise((done) => setTimeout(done, 5_000));
  const after = await balances(wallets.map(addr));
  let gains = 0n;
  for (const name of wallets) {
    const a = addr(name);
    const got = after.get(a)! - before.get(a)!;
    gains += got;
    if (name === "fee-recipient") continue;
    money({ what: `settlement: ${name} received what the SDK said it was owed`, want: owed.get(a) ?? 0n, got });
  }
  const fvDelta = (await balance(rpc, feeVault)) - fvBefore;
  money({
    what: "settlement: what left the campaigns = the wallets' gains + the fee vault's change",
    want: held,
    got: gains + fvDelta,
  });
  record(
    J,
    "fee recipient after the sweep",
    "works",
    `+${after.get(addr("fee-recipient"))! - before.get(addr("fee-recipient"))!} lamports; fee vault ${fvDelta}`,
  );
  await shots(page, "settled");
});
