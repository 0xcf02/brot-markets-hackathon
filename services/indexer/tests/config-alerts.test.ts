/**
 * Purpose: the fix round of the indexer's config alerts (Sprint 37 lane s37c; src/switch-alerts.ts, voucher-alerts.ts,
 *          config-watch.ts), through the real ingest with no cluster: the baseline comes from `ConfigInitialized`, so a
 *          first change that keeps its masks raises nothing; any `ConfigChanged` whose masks move raises
 *          `switch_changed`, whatever change it names; a new file's first sync raises no past flip, only one recent to
 *          the watch's start; a `VoucherReclaimed` while VOUCHER is off raises `voucher_reclaimed_off` (with the voucher,
 *          never the baker), one while VOUCHER is on nothing; the voucher alert's runbook exists, says who acts, how and
 *          by when, and is in the runbooks' index.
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
import { switchWatch } from "../src/switch-alerts";
import { VOUCHER_RUNBOOK, voucherWatch } from "../src/voucher-alerts";
import { voucherReclaimed } from "./fake-chain-v5";
import { ADDR, noLive, scripted, teamSet, txOf, type FakeEvent, type Script } from "./fake-chain";

const ROOT = join(import.meta.dir, "../../..");
/** txOf's block time is 1,800,000,000 + slot; the watch "starts" at slot 1,000's time. */
const NOW = () => (1_800_000_000 + 1_000) * 1_000;

const initialized = (featuresEnabled: number, kindsEnabled: number): FakeEvent => {
  const zero = T.getConfigInitializedDecoder().decode(new Uint8Array(1_024));
  return { name: "ConfigInitialized", data: { ...zero, switches: { featuresEnabled, kindsEnabled } } };
};
const changed = (change: T.ConfigChange, featuresEnabled: number, kindsEnabled: number): FakeEvent => {
  const event = teamSet([]);
  return { ...event, data: { ...event.data, change, switches: { featuresEnabled, kindsEnabled } } };
};

async function world(txs: Script["txs"]) {
  const script: Script = { txs };
  const store = openStore(":memory:");
  const ingest = createIngest(scripted(script).rpc, store, { readLive: noLive, pageSize: 1_000 });
  const lines: string[] = [];
  const alerter = createAlerter({ emit: (line) => lines.push(line), now: NOW });
  return { script, store, ingest, lines, alerter };
}

describe("the config alerts, after the fix round", () => {
  test("the baseline is ConfigInitialized's, and every ConfigChanged's masks are compared", async () => {
    const w = await world([txOf("a-init", 990, [initialized(63, 14)])]);
    const watch = switchWatch(w.store, w.alerter, { now: NOW }); // a new file: its first sync is history but recent
    w.script.txs.push(
      txOf("b-team", 991, [changed(T.ConfigChange.Team, 63, 14)]), // the same masks as at the initialization
      txOf("c-limits", 992, [changed(T.ConfigChange.Limits, 63 - 4, 14)]), // masks moved under another change kind
    );
    await w.ingest.refresh();
    expect(watch.check()).toBe(1);
    expect(JSON.parse(w.lines[0]!)).toMatchObject({
      kind: "switch_changed",
      features_off: "turbo",
      features_before: 63,
    });
  });

  test("a new file's first sync raises no past flip, only a recent one", async () => {
    const w = await world([
      txOf("a-init", 10, [initialized(0, 0)]),
      txOf("b-open", 20, [changed(T.ConfigChange.Switches, 63, 14)]), // long before the watch started
    ]);
    const watch = switchWatch(w.store, w.alerter, { now: NOW });
    await w.ingest.refresh();
    expect(watch.check()).toBe(0);
    w.script.txs.push(txOf("c-flip", 995, [changed(T.ConfigChange.Switches, 63 + 256, 14)]));
    await w.ingest.refresh();
    expect(watch.check()).toBe(1);
    expect(JSON.parse(w.lines[0]!)).toMatchObject({ features_on: "usdc" });
  });

  test("a voucher reclaimed while VOUCHER is off alerts, never naming the baker; one while it is on does not", async () => {
    const [voucher, baker, loader] = [ADDR(4), ADDR(5), ADDR(6)];
    const w = await world([txOf("a-init", 10, [initialized(63, 14)])]);
    await w.ingest.refresh();
    const watch = voucherWatch(w.store, w.alerter, { now: NOW });
    w.script.txs.push(
      txOf("b-on", 990, [voucherReclaimed(voucher, baker, loader, 5n)]),
      txOf("c-off", 991, [changed(T.ConfigChange.Switches, 63 - 8, 14)]),
      txOf("d-off", 992, [voucherReclaimed(ADDR(7), baker, loader, 7n)]),
    );
    await w.ingest.refresh();
    expect(watch.check()).toBe(1);
    expect(watch.check()).toBe(0);
    const line = JSON.parse(w.lines[0]!);
    expect(line).toMatchObject({
      kind: "voucher_reclaimed_off",
      voucher: ADDR(7),
      amount: "7",
      runbook: VOUCHER_RUNBOOK,
    });
    expect(w.lines[0]).not.toContain(baker);
    expect(voucherWatch(w.store, createAlerter({ emit: (l) => w.lines.push(l) })).check()).toBe(0); // a restart
  });

  test("the voucher alert's runbook exists, says who acts, how and by when, and is in the index", () => {
    expect(existsSync(join(ROOT, VOUCHER_RUNBOOK))).toBe(true);
    const text = readFileSync(join(ROOT, VOUCHER_RUNBOOK), "utf8");
    for (const section of ["**Who acts.**", "**How", "**By when.**"]) expect(text).toContain(section);
    expect(readFileSync(join(ROOT, "deploy/vps/runbooks/README.md"), "utf8")).toContain("(voucher-reclaimed-off.md)");
  });
});
