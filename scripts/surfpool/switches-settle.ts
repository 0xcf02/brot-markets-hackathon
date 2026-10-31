/**
 * Purpose: the settlement half of the switches rehearsal (scripts/surfpool/switches.ts; Sprint 37 lane s37c), run with
 *          **every switch off**: past the deadlines the keeper's own cycle (services/keeper/src/cycle.ts, settlement on,
 *          with its v5 builders and its USDC memory) resolves every campaign NO, waits out the review window, tallies,
 *          finalizes, pays every entry, the creator shares (a co-creator's part too), the prizes and the sponsor prize,
 *          collects Brot's fee, closes each campaign, reclaims the unspent voucher and sweeps the fee vault (SOL and
 *          USDC). The money is counted before and after: the lamports of every wallet the rehearsal made, of every
 *          program account and of every token account involved, and the USDC units of the token accounts, are the same
 *          (only the keeper, which is not counted, pays fees); every campaign, entry, prize and voucher account is gone.
 * Version: 0.1.0
 * Sprint:  37 (V1 switch-on), lane s37c
 */
import { generateKeyPairSigner, type Address } from "@solana/kit";

import {
  ACCOUNT_TAG,
  decodeCampaign,
  escrowAddress,
  feeVaultTokenAddress,
  PROGRAM_ID,
  Status,
  vaultTokenAddress,
} from "@brot/sdk/read";
import { ataAddress } from "@brot/sdk/tx";

import { Backoff, DailyClock } from "../../services/keeper/src/backoff";
import { runCycle, type CycleContext } from "../../services/keeper/src/cycle";
import { createUsdcState } from "../../services/keeper/src/usdc-state";
import { SDK_V5_BUILDERS } from "../../services/keeper/src/v5-builders";
import { account, airdrop, balance } from "../validator/rpc";
import { refreshPrices } from "../validator/world";
import type { Made } from "./switches-acts";
import { units, writeAta } from "./usdc-world";
import { check, readConfigOf, say, SOL, type SwitchWorld } from "./switches-world";

const travel = (w: SwitchWorld, at: bigint) =>
  w.rpc.call("surfnet_timeTravel", [{ absoluteTimestamp: Number(at) * 1000 }]);
const TAG_NAMES = new Map(Object.entries(ACCOUNT_TAG).map(([name, tag]) => [tag as number, name]));

type ProgramAccount = { pubkey: string; account: { lamports: number | bigint; data: [string, string] } };

/** Every account the program owns: its address, lamports and tag name ("none" for a data-less vault). */
async function programAccounts(w: SwitchWorld) {
  const list = await w.rpc.call<ProgramAccount[]>("getProgramAccounts", [PROGRAM_ID, { encoding: "base64" }]);
  return list.map((a) => {
    const data = Buffer.from(a.account.data[0], "base64");
    return {
      address: a.pubkey,
      lamports: BigInt(a.account.lamports),
      tag: data.length ? (TAG_NAMES.get(data[0]!) ?? "?") : "none",
    };
  });
}

/** The token accounts the USDC campaigns may move units through: vaults, escrows, every party's and the fee side's. */
async function tokenAccounts(w: SwitchWorld, made: Made) {
  const parties = [...new Set([...made.parties, w.feeRecipient.address])] as Address[];
  const out = [await feeVaultTokenAddress(w.mint), ...(await Promise.all(parties.map((p) => ataAddress(p, w.mint))))];
  for (const c of made.campaigns.filter((c) => c.usdc)) {
    out.push(await vaultTokenAddress(c.campaign));
    for (const p of parties) out.push(await escrowAddress(c.campaign, p, w.mint));
  }
  return [...new Set(out)];
}

/** The counted lamports and units: wallets, program accounts, token accounts. */
async function money(w: SwitchWorld, made: Made, tokens: Address[]) {
  const wallets = [...new Set([...made.parties, w.feeRecipient.address])];
  let lamports = 0n;
  for (const a of wallets) lamports += await balance(w.rpc, a);
  for (const a of await programAccounts(w)) lamports += a.lamports;
  let usdc = 0n;
  for (const t of tokens) {
    lamports += (await account(w.rpc, t))?.lamports ?? 0n;
    usdc += await units(w, t);
  }
  return { lamports, usdc };
}

/** The keeper's cycle context over the surfnet: settlement on, every v5 step, retries at once. */
function keeperContext(w: SwitchWorld, payer: Awaited<ReturnType<typeof generateKeyPairSigner>>): CycleContext {
  return {
    landing: {
      ...{ rpc: w.kit, payer, fees: { floor: 0n, ceiling: 1_000_000n, maxLamports: 1_000_000n }, batchMax: 6 },
      timing: { rebroadcastMs: 1_000, maxWaitMs: 30_000 },
    },
    settle: {
      ...{ enabled: true, backoff: new Backoff(0, 0), claims: new DailyClock(), sweepMinLamports: 0n },
      ...{ log: () => {}, usdc: createUsdcState(), v5: SDK_V5_BUILDERS },
    },
    watch: null,
    pyth: null,
  };
}

export async function settleAll(w: SwitchWorld, made: Made) {
  const config = await readConfigOf(w.rpc);
  check(config.switches.featuresEnabled === 0 && config.switches.kindsEnabled === 0, "settling with every switch off");
  await writeAta(w, w.feeRecipient.address, 0n); // where the USDC sweep goes
  const tokens = await tokenAccounts(w, made);
  const before = await money(w, made, tokens);
  const feesBefore = await balance(w.rpc, w.feeRecipient.address);
  const keeper = await generateKeyPairSigner();
  await airdrop(w.rpc, keeper.address, 100n * SOL);
  const ctx = keeperContext(w, keeper);
  const campaigns = made.campaigns.map((c) => c.campaign);
  const read = async () =>
    Promise.all(
      campaigns.map(async (at) => ((await account(w.rpc, at)) ? decodeCampaign((await account(w.rpc, at))!) : null)),
    );
  const deadline = (await read()).reduce((max, c) => (c && c.deadlineAt > max ? c.deadlineAt : max), 0n);
  await travel(w, deadline + 120n);
  await refreshPrices(w.rpc);
  let cycles = 0;
  let traveled = false;
  for (; cycles < 12; cycles++) {
    const report = await runCycle(ctx, false);
    say(
      "keeper",
      `cycle ${cycles + 1}: resolved ${report.counts.resolved}, settle landed ${report.settle.landed}, refused ${report.settle.refused}, failed ${report.settle.failed}`,
    );
    const live = (await read()).filter((c) => c !== null);
    const voucherLeft = (await Promise.all(made.vouchers.map((v) => account(w.rpc, v)))).some((v) => v !== null);
    if (live.length === 0 && !voucherLeft) break;
    if (!traveled && live.every((c) => c!.status !== Status.Open)) {
      const ends = live.reduce((max, c) => (c!.reviewEndsAt > max ? c!.reviewEndsAt : max), 0n);
      await travel(w, ends + 5n);
      traveled = true;
    }
  }
  const after = await money(w, made, tokens);
  const left = await programAccounts(w);
  const gone = ["campaign", "entry", "prizeSponsor", "voucher", "openingCredits"].filter((t) =>
    left.some((a) => a.tag === t),
  );
  check(
    gone.length === 0,
    `every campaign, entry, prize, voucher and credit account is closed (${left.length} program accounts left: ${[...new Set(left.map((a) => a.tag))].join(", ")})`,
  );
  check(
    after.lamports === before.lamports,
    `lamports counted before and after settlement: ${before.lamports} = ${after.lamports}, none made, none lost`,
  );
  check(after.usdc === before.usdc, `USDC units counted before and after: ${before.usdc} = ${after.usdc}`);
  const fees = (await balance(w.rpc, w.feeRecipient.address)) - feesBefore;
  check(fees > 0n, `the fee recipient received Brot's part through the sweep: ${fees} lamports`);
  return { cycles: cycles + 1, before, after, fees, leftover: left.length };
}
