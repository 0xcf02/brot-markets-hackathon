/**
 * Purpose: the published counting script of a typed guess's pot (QUESTION-FORMATS-SPEC 1.0.5 section 6.7; Sprint 53, lane qs, red team M2; the runbook
 *          `guess-pass` and `guess-unconfirmed`): any wallet sends the counts the keeper would send, WITHOUT the keeper's daily bound, so a pot
 *          whose hostile first claim needs more transactions than the bound lets through in time (the table of the runbook) is finished by a
 *          person before the 30-day backstop refunds it. The same code the keeper runs: the plan (src/pot-plan.ts, guess-plan.ts) over the pot's
 *          entries, each step built by the SDK's builders (src/pot-usdc.ts's `itemOf`) and landed by the keeper's own landing (simulation first,
 *          instructions the program refuses dropped). It sends ONLY what counts: the page of a tally, the zero-join tally of a later pass, a recount
 *          (carrying the claim the keeper would send: the SDK's right radius from the pot's entries) and, once the radius is confirmed, `pot_finalize`; never a payment (the keeper pays). It stops when the pot is no longer counting, when
 *          a round lands nothing, or after `--rounds` rounds (default 60: a claim-less pot on the widest grid needs 42). SIMULATES and sends nothing unless `--yes`. Never run by the lane that
 *          wrote it (no key, no cluster): its test runs on LiteSVM.
 * Version: 0.3.0 (the fix round: no URL in any error, `--radius`, a claim that cannot be read is told and 0 is sent, the listing kept across rounds, 60 rounds; 0.2.0, the pair pass: the recount carries the claim; 0.1.0)
 * Sprint:  53 (lane qs)
 *
 * Usage: bun services/keeper/scripts/guess-count.ts --pot <guess pot address> [--keypair <wallet.json>] [--rounds <n>] [--radius <n>] [--yes]
 *        `--radius`: the claim every recount carries (the right radius, in the feed's own units) when you know it and the read fails. The RPC URL (it may carry a key): `RPC_URL_FILE=<a file holding it>`, or `RPC_URL=<url>` in the environment; `--rpc <url>` for a
 *        public URL only. No RPC URL is printed, not even its host: only where it came from. Without any, the public devnet's. The wallet
 *        pays the fee of each transaction (about 5,000 lamports and a priority fee of at most 50,000 micro-lamports a unit) and nothing else.
 */
import { homedir } from "node:os";
import { join } from "node:path";
import { address, type TransactionSigner } from "@solana/kit";
import { readChainTime, rpcFor, type SolanaRpc } from "@brot/sdk/read";

import { createCakeMemory } from "../src/cake-memory";
import { afterLanded, guessActive, guessDone, isPassStage } from "../src/guess-plan";
import { guessClaim, type ClaimReader } from "../src/guess-radius";
import { landItems, type LandingContext } from "../src/landing";
import { listPotEntries, readPots, createPotScan, type PotAt, type PotEntryAt } from "../src/pot-chain";
import { planPot, potStepKey } from "../src/pot-plan";
import { itemOf } from "../src/pot-usdc";
import type { SendTiming } from "../src/send";
import { loadKeeperSigner } from "../src/signer";
import { rpcUrlOf } from "./race-record";
import { describeError, installRedactingHandler } from "./redact-errors";

/** Rounds a run takes by default: 21 passes of two rounds (the tallies, the recount) on the widest grid, a claim-less pot's worst, and the first pass's. */
export const DEFAULT_ROUNDS = 60;

/** `radius`: the claim every recount carries (`--radius`), instead of the one read from the entries. */
export type CountRun = { rpc: SolanaRpc; payer: TransactionSigner; pot: string; send: boolean; rounds?: number; timing?: SendTiming; radius?: bigint; read?: ClaimReader };

/** A claim `--radius` gave, or the SDK's right radius from the pot's entries; a read that fails sends the claim 0, said (the keeper's rule after an hour). */
async function claimFor(o: CountRun, memory: object, at: PotAt) {
  if (o.radius !== undefined) return { claim: o.radius, note: "the claim was given (--radius)" };
  try {
    return { claim: await guessClaim(memory, o.rpc, { address: at.address, cake: at.cake!, opensAt: at.cake!.content.opensAt }, o.read), note: null };
  } catch (error) {
    // The keeper waits an hour and then sends the claim 0; a person's run goes on at once, and says so (no URL: describeError cuts them).
    return { claim: 0n, note: `the claim could not be read (${describeError(error)}): the claim 0 is sent, the program's median searches alone` };
  }
}

/** The pot as the chain holds it now (through the keeper's own reader), or null when its account is gone. */
async function potNow(rpc: SolanaRpc, pot: string): Promise<PotAt | null> {
  const scan = createPotScan();
  scan.known.add(pot);
  scan.nextAt = Number.MAX_SAFE_INTEGER; // no discovery: the one pot named
  return (await readPots(rpc, scan, null, 0))[0] ?? null;
}

/** Counts the pot round by round; the summary names, per round, what was planned and what each step did. */
export async function runCount(o: CountRun) {
  const landing: LandingContext = {
    ...{ rpc: o.rpc, payer: o.payer, dryRun: !o.send, batchMax: 10, ...(o.timing ? { timing: o.timing } : {}) },
    fees: { floor: 0n, ceiling: 50_000n, maxLamports: 50_000n },
  };
  const rounds: { planned: number; kinds: Record<string, number>; outcomes: Record<string, number>; claim?: string; note?: string }[] = [];
  const memory = createCakeMemory();
  let state = "not a guess pot in its passes";
  let [entries, listedPass]: [PotEntryAt[] | null, number] = [null, -1]; // listed once and kept across the rounds of a pass (the keeper lists once a run)
  for (let round = 0; round < (o.rounds ?? DEFAULT_ROUNDS); round++) {
    const at = await potNow(o.rpc, o.pot);
    if (at === null) throw new Error(`no pot at ${o.pot}`);
    if (!guessActive(at) || !isPassStage(at)) break;
    state = `pass ${at.pot.guess.pass}, guess_state ${at.pot.guessState}`;
    const chain = await readChainTime(o.rpc);
    if (entries === null || listedPass !== at.pot.guess.pass) [entries, listedPass] = [await listPotEntries(o.rpc, address(o.pot)), at.pot.guess.pass];
    // Only what counts; `pot_finalize` once the radius is confirmed (the backstop's refund is the keeper's, or anyone's, past its day).
    const planned = planPot(at, entries, chain).filter(
      (s) => s.kind === "tally" || s.kind === "guessRecount" || (s.kind === "finalize" && guessDone(at)),
    );
    // Every recount carries a claim (a right one ends the search at the pass it lands): the SDK's radius from the public data, or `--radius`.
    const { claim, note } = planned.some((s) => s.kind === "guessRecount") ? await claimFor(o, memory, at) : { claim: 0n, note: null };
    const steps = planned.map((s) => (s.kind === "guessRecount" ? { ...s, radius: claim } : s));
    if (steps.length === 0) break;
    const results = await landItems(landing, await Promise.all(steps.map((s) => itemOf(s, null))));
    const count = (xs: string[]) => xs.reduce<Record<string, number>>((m, x) => ({ ...m, [x]: (m[x] ?? 0) + 1 }), {});
    const [claimed, noted] = [steps.some((s) => s.kind === "guessRecount"), note !== null];
    rounds.push({ planned: steps.length, kinds: count(steps.map((s) => s.kind)), outcomes: count(results.map((r) => r.outcome)), ...(claimed ? { claim: String(claim) } : {}), ...(noted ? { note: note! } : {}) });
    const landed = new Set(results.filter((r) => r.outcome === "landed").map((r) => r.key));
    entries = afterLanded(entries, steps.filter((s) => landed.has(potStepKey(s))), at.pot.guess.pass);
    if (!o.send || landed.size === 0) break; // a simulation shows one round: what follows needs what lands
  }
  return { pot: o.pot, send: o.send, state, rounds };
}

if (import.meta.main) {
  installRedactingHandler(); // an uncaught error never prints the RPC URL, its host or its key (red team M5)
  const arg = (name: string) => {
    const i = process.argv.indexOf(`--${name}`);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  const pot = arg("pot");
  if (!pot) throw new Error("usage: --pot <guess pot address> [--keypair <wallet.json>] [--rounds <n>] [--radius <n>] [--yes]; see the header");
  const rpc = rpcUrlOf(arg("rpc"), process.env);
  const payer = await loadKeeperSigner(arg("keypair") ?? join(homedir(), ".config/solana/id.json"));
  const send = process.argv.includes("--yes");
  console.log(JSON.stringify({ rpc: rpc.from, wallet: payer.address, send }));
  const rounds = arg("rounds") === undefined ? undefined : Number(arg("rounds"));
  const radius = arg("radius") === undefined ? undefined : BigInt(arg("radius")!);
  const result = await runCount({ rpc: rpcFor(rpc.url), payer, pot, send, ...(rounds === undefined ? {} : { rounds }), ...(radius === undefined ? {} : { radius }) });
  console.log(JSON.stringify(result, null, 2));
}
