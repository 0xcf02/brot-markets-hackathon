/**
 * Purpose: the keeper's stage-1 route for a contested POT (Sprint 55, lane qs; QUESTION-FORMATS-SPEC 1.0.5 section 7.8; src/pot-contest.ts),
 *          end to end on LiteSVM with the program's binary: a team key opens the contest (never the keeper's act), then only the keeper's
 *          `contestTask` runs. Walked: question 63's shape (three prices, six records): before stage 1's deadline the same reading is refused
 *          by design (`RereadBeforeTimelock`), learnt ONCE (no second simulation while it waits), and from the deadline the page lands and the
 *          question is final (`stage_one_result` 1); a final pot is never simulated again; a pot on counters (nothing a later read can prove)
 *          goes to stage 2 with its alert; a price pot whose proofs the keeper cannot find is re-read with none, which the program sends to
 *          stage 2, and alerted as proofless (decision 21). Needs target/deploy/brot_markets.so.
 * Version: 0.1.0
 * Sprint:  55 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner } from "@solana/kit";
import { ContestStage } from "@brot/sdk/read";

import { cakeRecordIx, cakeResolveIx } from "../../../tests/brot/questions-cake-flow";
import { addresses, setDamm } from "../../../tests/brot/questions-counters-kit";
import { joinPot, potContestIx } from "../../../tests/brot/questions-pot-flow";
import { resolvePot } from "../../../tests/brot/questions-pot-records";
import { ask, openPot, PotFormat, potWorld, readPot, ZERO } from "../../../tests/brot/questions-pot-kit";
import { expectOk, fundedWallet, now, send, setTime } from "../../../tests/brot/setup";
import { createCakeMemory } from "../src/cake-memory";
import { readChainView } from "../src/chain";
import { contestTask } from "../src/contest";
import { createPotScan, readPots } from "../src/pot-chain";
import { planPage } from "../src/pot-reread-page";
import { chainRpc } from "./kit/litesvm-rpc";
import { FROM, STAGE1, TO } from "../../../tests/brot/questions-pot-contested";

const FORMATS = (1 << PotFormat.MultipleChoice) | (1 << PotFormat.Ranking) | (1 << PotFormat.Guess) | (1 << PotFormat.Ranges);
type World = Awaited<ReturnType<typeof potWorld>>;

/** The keeper's side over `w`: its funded wallet, the contest's dependencies and one run of `contestTask`. `chain` is made before any transaction. */
async function keeperOn(w: World, chain: ReturnType<typeof chainRpc>) {
  const payer = await fundedWallet(w, 10n);
  const memory = createCakeMemory();
  const [alerts, logs] = [[] as string[], [] as string[]];
  const deps = {
    rpcB: chain.rpc,
    alerter: { alert: (kind: string, key: string) => alerts.push(`${kind}:${key}`) > 0 },
    waits: new Map<string, bigint>(),
    failures: new Map<string, { tries: number; until: bigint }>(),
    log: (event: string) => void logs.push(event),
    potPage: (at: never, mayPost: boolean) =>
      planPage({ deps: null, rpc: chain.rpc, writer: payer.address, memory, mayPost }, at),
  };
  const landing = {
    ...{ rpc: chain.rpc, payer, fees: { floor: 0n, ceiling: 1_000_000n, maxLamports: 1_000_000n }, batchMax: 10 },
    ...{ timing: { rebroadcastMs: 0, maxWaitMs: 5_000 }, dryRun: false },
  };
  const scan = createPotScan();
  const run = async (send = true) => {
    const view = await readChainView(chain.rpc, payer.address);
    view.pots = await readPots(chain.rpc, scan, view.config, 1_000_000);
    return contestTask(deps as never, landing as never, view, send);
  };
  return { run, alerts, logs, deps };
}
const sims = (chain: ReturnType<typeof chainRpc>) => chain.calls.filter((c) => c === "simulateTransaction").length;

describe("the keeper's stage-1 pages of a contested price pot", () => {
  test("the same reading waits for the deadline, once; from it the page lands and the question is final; then nothing more is sent", async () => {
    const w = await potWorld();
    const chain = chainRpc(w); // first: it records every transaction, so the proofs the records named can be found
    const o = await openPot(w, ask(w, {}));
    expectOk(o.sent);
    expectOk(await joinPot(w, await fundedWallet(w), o, 1, 10n ** 9n));
    await resolvePot(w, o, FROM, TO);
    expectOk(await send(w, [await potContestIx(w.team, o.pot, 1)]));
    const endsAt = now(w.client) + STAGE1;
    const k = await keeperOn(w, chain);

    expect(await k.run()).toMatchObject({ simulated: 1, waiting: 1, sent: 0, refused: 0, differs: 0 });
    expect(k.logs).toEqual(["pot-reread-waiting"]);
    const asked = sims(chain);
    expect(await k.run()).toMatchObject({ simulated: 0, waiting: 1, sent: 0 }); // learnt: no second simulation while it waits
    expect(sims(chain)).toBe(asked);
    expect(readPot(w, o.pot).stage_one_cursor).toBe(0);

    setTime(w.client, endsAt);
    expect(await k.run()).toMatchObject({ simulated: 1, sent: 1, differs: 0, refused: 0 });
    const pot = readPot(w, o.pot);
    expect([pot.stage_one_cursor, pot.stage_one_result, pot.final_at !== 0n]).toEqual([6, 1, true]);
    expect(k.alerts).toEqual([]);
    const after = sims(chain);
    expect(await k.run()).toMatchObject({ simulated: 0, sent: 0, refused: 0 }); // final: the settlement plan's
    expect(sims(chain)).toBe(after);
  });

  test("proofs the keeper cannot find: the page goes with none, the program sends the question to stage 2, told once as proofless", async () => {
    const w = await potWorld();
    const o = await openPot(w, ask(w, {}));
    expectOk(o.sent);
    await resolvePot(w, o, FROM, TO);
    const chain = chainRpc(w); // after the records: their transactions are unknown to it, and the keeper posts nothing (no service key)
    expectOk(await send(w, [await potContestIx(w.team, o.pot, 1)]));
    const k = await keeperOn(w, chain);
    expect(await k.run()).toMatchObject({ simulated: 1, sent: 1, differs: 1 });
    expect(k.alerts).toEqual([`contest_reread_differs:${o.pot}:proofs`, `contest_reread_differs:${o.pot}`]);
    expect(readPot(w, o.pot)).toMatchObject({ contest_state: ContestStage.Stage2, stage_one_result: 2 });
  });
});

describe("with KEEPER_SETTLE off the page is simulated and told once, and the pot waits before its next try", () => {
  test("a price pot whose proofs are not on chain: one try, then ten minutes of nothing, then one more; nothing is ever sent", async () => {
    const w = await potWorld();
    const o = await openPot(w, ask(w, {}));
    expectOk(o.sent);
    await resolvePot(w, o, FROM, TO);
    const chain = chainRpc(w);
    expectOk(await send(w, [await potContestIx(w.team, o.pot, 1)]));
    const k = await keeperOn(w, chain);
    const alerted: unknown[] = [];
    k.deps.alerter.alert = ((kind: string, key: string, fields: unknown) =>
      void alerted.push([kind, key, fields])) as never;
    expect(await k.run(false)).toMatchObject({ simulated: 1, sent: 0, differs: 1 });
    expect(k.logs).toEqual(["pot-reread-not-sent"]);
    expect(JSON.stringify(alerted[0])).toContain("KEEPER_SETTLE is off so none is posted");
    const [asked, reads] = [sims(chain), chain.calls.length];
    for (let again = 0; again < 3; again += 1) expect(await k.run(false)).toMatchObject({ simulated: 0, waiting: 1 });
    expect(sims(chain)).toBe(asked);
    expect(chain.calls.slice(reads).filter((c) => c === "getTransaction" || c === "getSignaturesForAddress")).toEqual([]);
    expect(readPot(w, o.pot).contest_state).toBe(ContestStage.Stage1); // nothing was sent
    setTime(w.client, now(w.client) + 601n);
    expect(await k.run(false)).toMatchObject({ simulated: 1, sent: 0 });
    expect(readPot(w, o.pot).contest_state).toBe(ContestStage.Stage1);
  });
});

describe("a contested pot on counters has nothing a later read can prove", () => {
  test("the page carries no proof, the program escalates to stage 2 at once, and the team is told", async () => {
    const w = await potWorld({ formats: FORMATS });
    const chain = chainRpc(w);
    const pools = await addresses(3);
    for (const pool of pools) setDamm(w, pool, { lpA: 1_000n });
    const operator = (await generateKeyPairSigner()).address;
    const o = await openPot(
      w,
      ask(w, { counters: pools.map((pool) => ({ pool })), answerCount: 4, operators: [operator, ZERO] }),
      "house",
      { extra: pools },
    );
    expectOk(o.sent);
    setTime(w.client, (readPot(w, o.pot).deadline_at as bigint) + 30n);
    pools.forEach((pool, i) => setDamm(w, pool, { lpA: 1_000n + BigInt(i) * 10n }));
    expectOk(await send(w, [cakeRecordIx(o.cake, o.pot, 1, 0b111, pools)]));
    expectOk(await send(w, [cakeResolveIx(o.cake, o.pot)]));
    expectOk(await send(w, [await potContestIx(w.team, o.pot, 1)]));
    const k = await keeperOn(w, chain);
    expect(await k.run()).toMatchObject({ simulated: 1, sent: 1, differs: 1 });
    expect(k.alerts).toEqual([`contest_reread_differs:${o.pot}`]); // not proofless: there was nothing to prove
    expect(readPot(w, o.pot)).toMatchObject({ contest_state: ContestStage.Stage2, stage_one_result: 2 });
  });
});
