/**
 * Purpose: the runner of the question runs (Sprint 56, lane qp): `--list` prints the matrix, `--markdown` prints MATRIX.md's
 *          table, `--only <q>[,<q>]` runs those questions, each in SOL and in USDC (`--currency sol|usdc` for one), each in its
 *          own offline surfnet inside the loopback-only namespace. A failed check exits 1 with the question, the step and the logs.
 * Version: 0.2.0 (Sprint 57, lane qw: a refusal-only run is counted apart; the world's opening is inside the cleanup)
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
import { setRun } from "./golden";
import { MAINNET_ONLY, MAINNET_RUNS, REFUSAL_ONLY, SCENARIOS, SOL_ONLY, slotMsOf } from "./scenarios";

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
let failed = 0;
let passed = 0;
let refused = 0;
const lost: string[] = [];

/** One run in a fresh surfnet (./attempt.ts: the world's opening and the first `getSlot` are inside its `try`, so its cleanup always runs). */
const attempt = (q: string, currency: string) =>
  runOnce(
    { open: () => openWorld(slotMsOf(q)), scenario: SCENARIOS[q]!, say },
    { q, currency, usdc: currency === "usdc" },
  );

for (const q of only) {
  if (!SCENARIOS[q]) {
    console.error(`no run for question ${q}`);
    process.exit(2);
  }
  for (const currency of currencies) {
    if (currency === "usdc" && SOL_ONLY.has(q)) continue;
    setRun(q);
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
    if (result.error === null && REFUSAL_ONLY.has(q)) {
      // A run that only checks the program's refusal settles nothing: it is counted apart, never among the passes (Sprint 56 red team F10).
      refused += 1;
      say("refusal checked", `question ${q} ${currency}: ${result.report}`);
      continue;
    }
    if (result.error === null) {
      passed += 1;
      say("pass", `question ${q} ${currency}: ${result.report}`);
      continue;
    }
    failed += 1;
    lost.push(`${q} ${currency}`);
    const error = result.error;
    console.error(`[fail] question ${q} ${currency}: ${error instanceof Error ? error.message : String(error)}`);
    if (error instanceof Error && process.env.QP_STACK) console.error(error.stack?.split("\n").slice(0, 8).join("\n"));
  }
}
const seconds = Math.round((Date.now() - began) / 1000);
say(
  "total",
  `${passed} runs passed, ${refused} refusal checked, ${failed} failed${failed ? ` (${lost.join(", ")})` : ""}, ${seconds} s (${(seconds / 60).toFixed(1)} min)`,
);
process.exit(failed === 0 ? 0 : 1);
