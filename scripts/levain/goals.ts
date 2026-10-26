/**
 * Purpose: the Levain goals and the packages they unlock (Sprint 32; spec 1.0 §5.2, §9.4; flows §3.11;
 *          services/ledger/src/levain/goals.ts), for the credits authority: each Levain creator's counted volume, its
 *          distinct wallets and the level they reach, and for each creator above its record's level the `credits_set`
 *          package (the level's balances, the record's expiry, its revision as `expected_revision`), written to one
 *          new file, mode 0600. Nothing is signed or sent: the credits authority applies a package in the panel (Sprint
 *          33) with its own wallet. The unsigned transaction waits for `credits_set`'s SDK builder (Sprint 25): when it
 *          lands, the step takes it injected (`buildPackage`) and the file carries each package's instruction; until
 *          then the step is off and the file says so. Read from one transaction of the indexer's file. Reads no RPC,
 *          holds no key.
 * Version: 0.1.0 (the review: one snapshot of the indexer's file)
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 *
 * Run: bun scripts/levain/goals.ts --cluster <devnet|mainnet|local> --indexer <indexer.sqlite> \
 *        --data-dir <the ledger's data directory> --out <dir>
 */
import { bdRegistryOf } from "../../services/ledger/src/bd/registry";
import { levainGoals, type Package } from "../../services/ledger/src/levain/goals";
import * as C from "../statements/common";

/** Builds a package's unsigned `credits_set`, as base64 transaction bytes; injected once Sprint 25 lands it. */
export type BuildPackage = (p: Package) => Promise<string>;

/** No `credits_set` builder in `@brot/sdk/tx` yet: the instruction is a stub (`InstructionNotBuilt`) until Sprint 25. */
export const SDK_BUILD_PACKAGE: BuildPackage | null = null;
export const PACKAGE_STEP_OFF =
  "off: credits_set's SDK builder has not landed (Sprint 25); apply each package in the panel";

export async function goalsCommand(argv: readonly string[], build: BuildPackage | null = SDK_BUILD_PACKAGE) {
  const flags = C.parseFlags(argv, [...C.INPUT_FLAGS, "out"], []);
  const out = C.need(flags, "out");
  const i = C.openInputs(flags);
  try {
    const g = i.snapshot((s) =>
      levainGoals({ ...{ indexer: i.indexer, prices: i.prices }, ...s, bds: bdRegistryOf(i.bd) }),
    );
    const packages =
      build === null
        ? g.packages
        : await Promise.all(g.packages.map(async (p) => ({ ...p, transaction: await build(p) })));
    const file = {
      kind: "brot-levain-packages/1",
      ...g,
      packages,
      transaction: build === null ? PACKAGE_STEP_OFF : "built",
    };
    const [path] = C.writeFiles(out, [{ name: `levain-packages-s${g.as_of_slot}.json`, text: C.jsonText(file) }]);
    const held = g.progress.filter((p) => p.held !== null).length;
    return [
      `Levain goals as of slot ${g.as_of_slot}: ${g.progress.length} creators, ${g.packages.length} package(s) to apply, ${held} held.`,
      `Transaction step: ${build === null ? PACKAGE_STEP_OFF : "built"}.`,
      `Written (mode 0600): ${path}`,
      "",
    ].join("\n");
  } finally {
    i.close();
  }
}

if (import.meta.main) await C.runCommand(() => goalsCommand(process.argv.slice(2)));
