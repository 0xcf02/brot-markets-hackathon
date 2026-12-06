/**
 * Purpose: the runner of the question runs (Sprint 56, lane qp): `--list` prints the matrix, `--markdown` prints MATRIX.md's
 *          table, `--only <q>[,<q>]` runs those questions, each in SOL and in USDC (`--currency sol|usdc` for one), each in its
 *          own offline surfnet inside the loopback-only namespace. A failed check exits 1 with the question, the step and the logs.
 * Version: 0.3.0 (Sprint 57, lane qw: a run that never reached its golden check is counted apart, mechanically (./tally.ts); the world's
 *          opening is inside the cleanup; two world failures in a row stop the pass)
 * Sprint:  56 (lane qp, Part A; Part B: `--all`)
 *
 *          `--all` runs every run in one process (CI's way, with `--no-isolation`: the surfnets are offline already, and their one
 *          outbound request, the version check, goes to a closed loopback proxy) and prints the total time; `--all --group a|b|c` a third of them;
 *          `--binary mainnet` the kinds 0 to 3 and 7 on target/mainnet/brot_markets.so.
 * Run: `SURFPOOL=1 ~/.cache/bt-orch/heavy.sh bun run scripts/surfpool/questions/run.ts --only 50` after
 * `bun run build:program`, with `surfpool` on PATH. CI runs it as four steps (MATRIX.md, "CI"): `--all --group a|b|c` and `--all --binary mainnet`, each with `--no-isolation`.
 */
import { isolateOrExit } from "../../validator/isolate";
import { MATRIX, matrixMarkdown } from "./matrix";
import { openWorld, say } from "./world";
import { runOnce } from "./attempt";
import { goldenReached, setRun } from "./golden";
import { MAINNET_ONLY, MAINNET_RUNS, SCENARIOS, SOL_ONLY, slotMsOf } from "./scenarios";
import { Tally } from "./tally";

const args = process.argv.slice(2);
if (args.includes("--list") || args.includes("--markdown")) {
  console.log(args.includes("--markdown") ? matrixMarkdown() : MATRIX.map((r) => `${r.q}\t${r.name}`).join("\n"));
  process.exit(0);
}
isolateOrExit(import.meta.path);

const pick = (flag: string) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
const everyRun = Object.keys(SCENARIOS)
  .filter((q) => !MAINNET_ONLY.includes(q))
  .sort((a, b) => parseInt(a) - parseInt(b) || a.localeCompare(b));
const mainnet = pick("--binary") === "mainnet";
if (mainnet) process.env.QP_BINARY = "mainnet";
/** `--group a|b|c`: every third run of the sorted list (about a third of the time each, under 9 minutes), so CI runs them as steps. */
const group = pick("--group");
const grouped = (list: string[]) => (group ? list.filter((_, i) => i % 3 === "abc".indexOf(group)) : list);
if (group && !["a", "b", "c"].includes(group)) {
  console.error("--group is a, b or c");
  process.exit(2);
}
const only = args.includes("--all")
  ? grouped(mainnet ? MAINNET_RUNS : everyRun)
  : args.includes("--only")
    ? pick("--only")!.split(",")
    : [];
const currencies = args.includes("--currency") ? [pick("--currency")!] : ["sol", "usdc"];
if (only.length === 0) {
  console.error("name the questions: --only 50,51, or --all (or --list)");
  process.exit(2);
}

const began = Date.now();
const tally = new Tally();
const planned = only.reduce((n, q) => n + currencies.filter((c) => !(c === "usdc" && SOL_ONLY.has(q))).length, 0);
let done = 0;

/** One run in a fresh surfnet (./attempt.ts: the world's opening and the first `getSlot` are inside its `try`, so its cleanup always runs). */
const attempt = (q: string, currency: string) => {
  setRun(q); // names the run for the golden check and clears its mark
  return runOnce(
    { open: () => openWorld(slotMsOf(q)), scenario: SCENARIOS[q]!, say, settled: goldenReached },
    { q, currency, usdc: currency === "usdc" },
  );
};

run: for (const q of only) {
  if (!SCENARIOS[q]) {
    console.error(`no run for question ${q}`);
    process.exit(2);
  }
  for (const currency of currencies) {
    if (currency === "usdc" && SOL_ONLY.has(q)) continue;
    let result = await attempt(q, currency);
    // A pinned run's write of the epoch's start can lose its race with the slot that overwrites it (a few ms in a 235 ms slot): run it
    // ONCE more, loudly, in a fresh surfnet. Never under a mutant (the retry would hide what the mutant is there to show).
    if (result.error && result.pinned && !process.env.QP_MUTANT) {
      say(
        "retry",
        `question ${q} ${currency}: a pinned run failed (${String(result.error).split("\n")[0]}); run once more`,
      );
      result = await attempt(q, currency);
    }
    done += 1;
    const kind = tally.add(`${q} ${currency}`, result);
    if (kind === "failed") {
      const error = result.error;
      console.error(`[fail] question ${q} ${currency}: ${error instanceof Error ? error.message : String(error)}`);
      if (error instanceof Error && process.env.QP_STACK)
        console.error(error.stack?.split("\n").slice(0, 8).join("\n"));
      if (tally.stopped) break run;
      continue;
    }
    // A run that ended clean but never reached its golden check settled nothing (a refusal checked, a gap measured): never a pass (Sprint 56 red team F10).
    say(kind === "passed" ? "pass" : "refusal checked", `question ${q} ${currency}: ${result.report}`);
  }
}
const seconds = Math.round((Date.now() - began) / 1000);
say("total", tally.line(seconds, tally.stopped ? planned - done : 0));
process.exit(tally.failed === 0 ? 0 : 1);
