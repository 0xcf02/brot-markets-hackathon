/**
 * Purpose: the runner of the question runs (Sprint 56, lane qp): `--list` prints the matrix, `--markdown` prints MATRIX.md's
 *          table, `--only <q>[,<q>]` runs those questions, each in SOL and in USDC (`--currency sol|usdc` for one), each in its
 *          own offline surfnet inside the loopback-only namespace. A failed check exits 1 with the question, the step and the logs.
 * Version: 0.1.0
 * Sprint:  56 (lane qp, Part A)
 *
 * Run: `SURFPOOL=1 ~/.cache/bt-orch/heavy.sh bun run scripts/surfpool/questions/run.ts --only 50` after
 * `bun run build:program`, with `surfpool` on PATH. Not a CI step (the TypeScript job has no room for it).
 */
import { isolateOrExit } from "../../validator/isolate";
import { MATRIX, matrixMarkdown } from "./matrix";
import { openWorld, say } from "./world";
import { SCENARIOS, SLOT_MS } from "./scenarios";

const args = process.argv.slice(2);
if (args.includes("--list") || args.includes("--markdown")) {
  console.log(args.includes("--markdown") ? matrixMarkdown() : MATRIX.map((r) => `${r.q}\t${r.name}`).join("\n"));
  process.exit(0);
}
isolateOrExit(import.meta.path);

const pick = (flag: string) => args[args.indexOf(flag) + 1];
const only = args.includes("--only") ? pick("--only")!.split(",") : [];
const currencies = args.includes("--currency") ? [pick("--currency")!] : ["sol", "usdc"];
if (only.length === 0) {
  console.error("name the questions: --only 50,51 (or --list)");
  process.exit(2);
}

let failed = 0;
for (const q of only) {
  const scenario = SCENARIOS[q];
  if (!scenario) {
    console.error(`no run for question ${q}`);
    process.exit(2);
  }
  for (const currency of currencies) {
    const started = Date.now();
    const w = await openWorld(SLOT_MS[q]);
    const slot0 = await w.rpc.call<number>("getSlot");
    try {
      say("run", `question ${q} in ${currency.toUpperCase()}`);
      const report = await scenario(w, currency === "usdc");
      const slot1 = await w.rpc.call<number>("getSlot");
      say(
        "pass",
        `question ${q} ${currency}: ${report} (${Math.round((Date.now() - started) / 1000)} s, slots ${slot0} to ${slot1})`,
      );
    } catch (error) {
      failed += 1;
      console.error(`[fail] question ${q} ${currency}: ${error instanceof Error ? error.message : String(error)}`);
      if (error instanceof Error && process.env.QP_STACK)
        console.error(error.stack?.split("\n").slice(0, 8).join("\n"));
    } finally {
      w.stop();
    }
  }
}
process.exit(failed === 0 ? 0 : 1);
