/**
 * Purpose: the switch alert (Sprint 37 lane s37c; src/switch-alerts.ts), through the real ingest with no cluster: a
 *          `ConfigChanged` of change Switches that turns a feature on raises one `switch_changed` line naming it and its
 *          runbook, one that turns a feature off names it as off, a kind's flip names the kind and the kinds' runbook;
 *          an unrelated change (Limits) and a Switches change that moves no bit raise nothing, and neither does the
 *          history the file held at start, nor a restart. Every runbook the alert may name exists, says who acts, how
 *          and by when, and is in the runbooks' index (the keeper's runbook rule, services/keeper/tests/runbooks.test.ts).
 * Version: 0.1.0
 * Sprint:  37 (V1 switch-on), lane s37c
 */
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import * as T from "../../../packages/sdk/src/idl/generated/types";

import { createAlerter } from "../src/alerts";
import { openStore } from "../src/db/store";
import { createIngest } from "../src/ingest";
import { SWITCH_RUNBOOKS, switchWatch } from "../src/switch-alerts";
import { noLive, scripted, teamSet, txOf, type FakeEvent, type Script } from "./fake-chain";

const ROOT = join(import.meta.dir, "../../..");

/** A `ConfigChanged` of `change`, the whole config after it zero but its switches. */
const configChanged = (change: T.ConfigChange, featuresEnabled: number, kindsEnabled: number): FakeEvent => {
  const event = teamSet([]);
  return { ...event, data: { ...event.data, change, switches: { featuresEnabled, kindsEnabled } } };
};

describe("the switch alert", () => {
  test("on, off and a kind each raise one line with their names and runbooks; nothing else does", async () => {
    const script: Script = { txs: [txOf("init", 10, [configChanged(T.ConfigChange.Team, 63, 14)])] };
    const store = openStore(":memory:");
    const ingest = createIngest(scripted(script).rpc, store, { readLive: noLive, pageSize: 1_000 });
    await ingest.refresh();
    const lines: string[] = [];
    const alerter = createAlerter({ emit: (line) => lines.push(line), now: () => 1_800_000_000_000 });
    const watch = switchWatch(store, alerter);
    expect(watch.check()).toBe(0); // the history at start

    script.txs.push(
      txOf("usdc-on", 11, [configChanged(T.ConfigChange.Switches, 63 - 4 + 256, 14)]),
      txOf("limits", 12, [configChanged(T.ConfigChange.Limits, 63 - 4 + 256, 14)]),
      txOf("same", 13, [configChanged(T.ConfigChange.Switches, 63 - 4 + 256, 14)]),
      txOf("kind-on", 14, [configChanged(T.ConfigChange.Switches, 63 - 4 + 256, 14 + 32)]),
      // Each name starts with its own letter: SIG makes the signature from it.
      txOf("x-usdc-off", 15, [configChanged(T.ConfigChange.Switches, 63 - 4, 14 + 32)]),
    );
    await ingest.refresh();
    expect(watch.check()).toBe(3);
    expect(watch.check()).toBe(0);
    const [on, kind, off] = lines.map((l) => JSON.parse(l));
    expect(on).toMatchObject({
      ...{ event: "alert", kind: "switch_changed", transports: "journal", features_on: "usdc", features_off: "turbo" },
      ...{
        kinds_on: null,
        kinds_off: null,
        features_before: 63,
        features_after: 315,
        kinds_before: 14,
        kinds_after: 14,
      },
      runbooks: "deploy/vps/runbooks/switch-usdc.md,deploy/vps/runbooks/switch-turbo.md",
    });
    expect(kind).toMatchObject({
      ...{ features_on: null, features_off: null, kinds_on: "dbc-graduated", kinds_off: null },
      runbooks: "deploy/vps/runbooks/switch-kinds.md",
    });
    expect(off).toMatchObject({
      features_on: null,
      features_off: "usdc",
      runbooks: "deploy/vps/runbooks/switch-usdc.md",
    });
    expect(off.key).toBe(`${off.signature}:0:0`);

    // A restart over the same file repeats nothing.
    expect(switchWatch(store, createAlerter({ emit: (line) => lines.push(line) })).check()).toBe(0);
    expect(lines).toHaveLength(3);
    store.close();
  });

  test.each(SWITCH_RUNBOOKS.map((file) => [file]))(
    "%s exists, says who acts, how and by when, in the index",
    (file) => {
      expect(existsSync(join(ROOT, file))).toBe(true);
      const text = readFileSync(join(ROOT, file), "utf8");
      for (const section of ["**Who acts.**", "**How", "**By when.**", "## Rollback"]) expect(text).toContain(section);
      const name = file.split("/").at(-1)!;
      expect(readFileSync(join(ROOT, "deploy/vps/runbooks/README.md"), "utf8")).toContain(`(${name})`);
    },
  );
});
