/**
 * Purpose: every V1 switch flipped on an offline Surfpool surfnet, ready but not flipped anywhere real (Sprint 37's
 *          "each switch flip: switching off stops new openings and never stops settlement", lane s37c). The config
 *          starts with every switch off, as the mainnet deploy ends (decision 7 of 2026-10-31). Then, one at a time,
 *          SPONSOR, SEEDER, TURBO, VOUCHER, CREDITS, HOUSE, USDC and CO_CREATOR, and the PriceTouch kind, are each
 *          turned on with the planner of scripts/deploy/switch-flip.ts, used once (the act the bit gates), turned off,
 *          and the same act shown refused (./switches-acts.ts). With every switch off again the keeper's own cycle
 *          settles every campaign, the prize, the credit and house openings, the USDC and co-created ones, and reclaims
 *          the voucher left unspent; the lamports and the USDC units are counted before and after (I10′: what was
 *          opened, added or loaded under a switch always settles; ./switches-settle.ts). FORNADA is not flipped: it is
 *          blocked until the five decisions (deploy/vps/runbooks/switch-fornada.md).
 * Version: 0.1.0
 * Sprint:  37 (V1 switch-on), lane s37c
 *
 * Run `SURFPOOL=1 ~/.cache/bt-orch/heavy.sh bun run scripts/surfpool/switches.ts` after `bun run build:program`, with
 * `surfpool` on PATH (or SURFPOOL_BIN). It re-runs itself in a loopback-only network namespace (`--no-isolation` skips
 * that) and sends nothing to any cluster. Any failed check exits 1.
 */
import { isolateOrExit } from "../validator/isolate";
import * as A from "./switches-acts";
import { settleAll } from "./switches-settle";
import * as V from "./switches-v1";
import { say, startSwitchWorld, type SwitchWorld } from "./switches-world";

isolateOrExit(import.meta.path);

async function run(w: SwitchWorld) {
  const made: A.Made = { campaigns: [], vouchers: [], parties: [] };
  const started = Date.now();
  const withPrize = await A.sponsor(w, made);
  await A.outcomes(w, made); // a YES and a voided Loaf for the settlement half (the fix round)
  await A.seeder(w, made, withPrize);
  await A.turbo(w, made, withPrize);
  await A.voucher(w, made, withPrize);
  await A.credits(w, made);
  await A.house(w, made);
  await V.usdc(w, made);
  await V.coCreator(w, made);
  await V.kind(w, made);
  const flips = Date.now() - started;
  const settled = await settleAll(w, made);
  say(
    "numbers",
    `${w.flips.length} flips, ${w.refusals.length} refusals, ${made.campaigns.length} campaigns, ${made.vouchers.length} voucher left to reclaim, in ${Math.round(flips / 1000)} s`,
  );
  for (const r of w.refusals) say("refused", r);
  say(
    "numbers",
    `settled by the keeper in ${settled.cycles} cycles: ${settled.before.lamports} lamports and ${settled.before.usdc} USDC units counted, unchanged; ${settled.parties} wallets paid exactly as the SDK says; the fee recipient received ${settled.fees} lamports; ${settled.leftover} program accounts left`,
  );
}

const world = await startSwitchWorld().catch((error: Error) => {
  console.error(`[fail] ${error.message}`);
  process.exit(1);
});
try {
  await run(world);
  say(
    "pass",
    "every switch turned on, used, turned off and refused; everything opened under it settled with them all off",
  );
  world.stop();
  process.exit(0);
} catch (error) {
  console.error(`[fail] ${error instanceof Error ? error.message : String(error)}`);
  world.stop();
  process.exit(1);
}
