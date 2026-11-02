/**
 * Purpose: the team's acts and the anyone-acts of the v5 pass (Sprint 36 lane s36b): `scripts/team/<act>.ts` run as a
 *          team member runs it (TEAM_KEYPAIR the run's team key, the local surfnet's URL, `--yes`), its output kept in
 *          the run's logs; every join tallied and a campaign finalized by the SDK, as any wallet may; and a wait for a
 *          campaign's status or its close.
 * Version: 0.1.0
 * Sprint:  36 (pre-beta verification), lane s36b
 */
import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { join } from "node:path";

import { decodeEntry, PROGRAM_ID, Status } from "@brot/sdk/read";
import * as B from "@brot/sdk/tx";

import { RPC_URL } from "../../scripts/e2e-v5/ports";
import { programAccounts } from "../../scripts/surfpool/switches-ledger";
import { account, expectOk } from "../../scripts/validator/rpc";
import { act, DIR, rpc, world } from "./kit";
import { readCampaign } from "./money";

/** `bun run scripts/team/<script>.ts <args> --url <surfnet> --yes` as `key`; throws with the tail when it fails. */
export function teamScript(key: string, script: string, args: string[]): string {
  const run = spawnSync("bun", ["run", `scripts/team/${script}.ts`, ...args, "--url", RPC_URL, "--yes"], {
    encoding: "utf8",
    env: { ...process.env, TEAM_KEYPAIR: join(world.keysDir, `${key}.json`) },
    timeout: 120_000,
  });
  const out = `${run.stdout ?? ""}${run.stderr ?? ""}`;
  appendFileSync(join(DIR, "logs", "team-scripts.log"), `\n$ ${script} ${args.join(" ")} (${key})\n${out}`);
  if (run.status !== 0)
    throw new Error(`${script} exited ${run.status}: ${out.trim().split("\n").slice(-3).join(" / ")}`);
  return out.trim().split("\n").slice(-1)[0] ?? "";
}

/** Tallies every join of `campaign` not tallied yet (any wallet may; `admin` pays). */
export async function tallyAll(campaign: string) {
  for (const a of (await programAccounts({ rpc } as never)).filter((a) => a.tag === "entry")) {
    const e = decodeEntry({ owner: PROGRAM_ID, data: a.data });
    if (e.campaign !== campaign || e.joinsTallied >= e.joinCount) continue;
    const ix = await B.buildTallyLateJoins({
      campaign: e.campaign,
      baker: e.baker,
      from: e.joinsTallied,
      to: e.joinCount,
    });
    expectOk(await act("admin", [ix]), "tally_late_joins");
  }
}

export async function finalize(campaign: string) {
  await tallyAll(campaign);
  expectOk(await act("admin", [await B.buildFinalizeCampaign({ campaign: campaign as never })]), "finalize_campaign");
}

/** Waits up to `ms` until `campaign` is in one of `statuses` (or closed, when `closed`). */
export async function waitFor(campaign: string, statuses: Status[], ms = 120_000, closed = false): Promise<string> {
  const until = Date.now() + ms;
  for (;;) {
    const c = await readCampaign(campaign);
    if (c === null && closed) return "closed";
    if (c && statuses.includes(c.status)) return Status[c.status]!;
    if (Date.now() > until) throw new Error(`still ${c ? Status[c.status] : "closed"} after ${ms / 1000} s`);
    await new Promise((done) => setTimeout(done, 2_000));
  }
}

export const closed = async (campaign: string) => (await account(rpc, campaign)) === null;
