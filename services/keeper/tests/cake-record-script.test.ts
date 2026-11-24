/**
 * Purpose: the published record script (scripts/cake-record.ts's `runRecord`; Sprint 47, lane qs; QUESTION-FORMATS-SPEC
 *          1.0.3 section 3.4) on LiteSVM with the binary: any wallet records 53's two baselines with `--send`; without
 *          it nothing changes on chain; with price records due and no key it stops and names the variable, never a
 *          key; a campaign of another kind is refused. Pyth's posting is the test kit's stand-in (kit/cake-standin.ts).
 * Version: 0.2.0 (the fix round: the moment's posting stand-in)
 * Sprint:  47 (lane qs)
 */
import { describe, expect, test } from "bun:test";

import * as P from "../../../tests/brot/program";
import { later, openCake } from "../../../tests/brot/questions-cake-flow";
import { cakeWorld, Format, onGrid, Source } from "../../../tests/brot/questions-cake-kit";
import { readCake } from "../../../tests/brot/questions-cake-read";
import { expectOk, fundedWallet, now } from "../../../tests/brot/setup";
import { runRecord } from "../scripts/cake-record";
import { standInPoster } from "./kit/cake-standin";
import { chainRpc } from "./kit/litesvm-rpc";

async function world() {
  const w = await cakeWorld();
  const subjects = [
    { source: Source.PythPrice, group: 0, feed: "SOL" as const },
    { source: Source.PythPrice, group: 1, feed: "ETH" as const },
  ];
  const o = await openCake(w, { format: Format.Duel, subjects, deadlineAt: onGrid(now(w.client) + 7n * P.DAY), orderDesc: 0 });
  expectOk(o.sent);
  later(w, 10n);
  const wallet = await fundedWallet(w, 5n);
  return { w, o, wallet, rpc: chainRpc(w).rpc };
}

describe("the published record script", () => {
  test("any wallet records the due baselines with --send; without it nothing changes", async () => {
    const { w, o, wallet, rpc } = await world();
    const stand = standInPoster(w);
    const base = { rpc, payer: wallet, campaign: o.campaign, hermes: {} as never, postProofs: stand.post };
    const dry = await runRecord({ ...base, send: false });
    expect(dry.due).toEqual([
      { subject: 0, what: 0 },
      { subject: 1, what: 0 },
    ]);
    expect(readCake(w, o.cake).recorded).toBe(0);
    const sent = await runRecord({ ...base, send: true });
    expect(sent.results).toEqual([{ what: 0, recorded: [0, 1], unproven: [], failed: null, wouldSend: false }]);
    expect(readCake(w, o.cake).recorded).toBe(0b0101);
  });

  test("price records due and no key: it stops on the variable's name; another kind is refused", async () => {
    const { o, wallet, rpc } = await world();
    const error = await runRecord({ rpc, payer: wallet, campaign: o.campaign, send: true, hermes: null }).catch(
      (e) => e,
    );
    expect(String(error.message)).toContain("set HERMES_API_KEY_FILE");
    const vault = await runRecord({ rpc, payer: wallet, campaign: wallet.address, send: false, hermes: null }).catch(
      (e) => e,
    );
    expect(vault).toBeInstanceOf(Error);
  });
});
