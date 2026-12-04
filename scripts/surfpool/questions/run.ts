/**
 * Purpose: the runner of the question runs (Sprint 56, lane qp): `--list` prints the matrix, `--markdown` prints MATRIX.md's
 *          table, `--only <q>[,<q>]` runs those questions, each in SOL and in USDC (`--currency sol|usdc` for one), each in its
 *          own offline surfnet inside the loopback-only namespace. A failed check exits 1 with the question, the step and the logs.
 * Version: 0.1.0
 * Sprint:  56 (lane qp, Part A; Part B: `--all`)
 *
 *          `--all` runs every run in one process (CI's way, with `--no-isolation`: the surfnets are offline already) and prints the total time.
 * Run: `SURFPOOL=1 ~/.cache/bt-orch/heavy.sh bun run scripts/surfpool/questions/run.ts --only 50` after
 * `bun run build:program`, with `surfpool` on PATH. Not a CI step (the TypeScript job has no room for it).
 */
import { isolateOrExit } from "../../validator/isolate";
import { MATRIX, matrixMarkdown } from "./matrix";
import { openWorld, say } from "./world";
import { setRun } from "./golden";
import { MAINNET_RUNS, SCENARIOS, SOL_ONLY, slotMsOf } from "./scenarios";

const args = process.argv.slice(2);
if (args.includes("--list") || args.includes("--markdown")) {
  console.log(args.includes("--markdown") ? matrixMarkdown() : MATRIX.map((r) => `${r.q}\t${r.name}`).join("\n"));
  process.exit(0);
}
isolateOrExit(import.meta.path);

const pick = (flag: string) => args[args.indexOf(flag) + 1];
const everyRun = Object.keys(SCENARIOS).sort((a, b) => parseInt(a) - parseInt(b) || a.localeCompare(b));
const mainnet = pick("--binary") === "mainnet";
if (mainnet) process.env.QP_BINARY = "mainnet";
const only = args.includes("--all")
  ? mainnet
    ? MAINNET_RUNS
    : everyRun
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
const lost: string[] = [];
for (const q of only) {
  const scenario = SCENARIOS[q];
  if (!scenario) {
    console.error(`no run for question ${q}`);
    process.exit(2);
  }
  for (const currency of currencies) {
    if (currency === "usdc" && SOL_ONLY.has(q)) continue;
    setRun(q);
    const started = Date.now();
    const w = await openWorld(slotMsOf(q));
    const slot0 = await w.rpc.call<number>("getSlot");
    try {
      say("run", `question ${q} in ${currency.toUpperCase()}`);
      const report = await scenario(w, currency === "usdc");
      const slot1 = await w.rpc.call<number>("getSlot");
      passed += 1;
      say(
        "pass",
        `question ${q} ${currency}: ${report} (${Math.round((Date.now() - started) / 1000)} s, slots ${slot0} to ${slot1})`,
      );
    } catch (error) {
      failed += 1;
      lost.push(`${q} ${currency}`);
      console.error(`[fail] question ${q} ${currency}: ${error instanceof Error ? error.message : String(error)}`);
      if (error instanceof Error && process.env.QP_STACK)
        console.error(error.stack?.split("\n").slice(0, 8).join("\n"));
    } finally {
      w.stop();
    }
  }
}
const seconds = Math.round((Date.now() - began) / 1000);
say(
  "total",
  `${passed} runs passed, ${failed} failed${failed ? ` (${lost.join(", ")})` : ""}, ${seconds} s (${(seconds / 60).toFixed(1)} min)`,
);
process.exit(failed === 0 ? 0 : 1);
