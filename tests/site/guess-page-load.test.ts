/**
 * Purpose: the typed guess's page through its LOAD (Sprint 52's fix round, differential H2, coordinator L8): the page's loader reads the
 *          wallet's entry on a guess pot (no answers: answer 0, one entry per wallet), so "Your guess is ..." and the read-only
 *          input are reachable; and a guess pot whose format is off, or whose source is not public, is "hidden" by the loader, which then
 *          asks the chain for nothing of the wallet (the recording RPC fails the test when the gate is removed from the load). Needs the
 *          binary (LiteSVM, in process, behind the fake RPC).
 *          Filter: `bun test tests/ -t "the typed guess's page load"`.
 * Version: 0.1.0
 * Sprint:  52 (lane qw, fix round)
 */
import { afterEach, describe, expect, test } from "bun:test";
import { createSolanaRpc } from "@solana/kit";

import * as R from "@brot/sdk/read";

import { guessPageModel } from "../../app/features/pot/guess-model";
import { loadPot } from "../../app/features/pot/load";
import * as P from "../brot/program";
import { guessOpened, place } from "../brot/questions-guess-kit";
import { E8, potWorld } from "../brot/questions-pot-kit";
import { expectOk, fundedWallet, type World } from "../brot/setup";
import { startFakeRpc, type FakeRpc } from "../sdk/fake-rpc";

let rpc: FakeRpc | null = null;
afterEach(() => rpc?.close());

const configOf = async (w: World) => {
  const a = w.client.svm.getAccount(await P.configPda());
  if (!a.exists) throw new Error("no config");
  return R.decodeGlobalConfig({ owner: a.programAddress, data: new Uint8Array(a.data) });
};

function spied(url: string) {
  const asked: string[] = [];
  const real = createSolanaRpc(url);
  const spy = new Proxy(real, {
    get(target, name) {
      const value = (target as never as Record<string, unknown>)[name as string];
      if (typeof value !== "function") return value;
      return (...args: unknown[]) => {
        asked.push(`${String(name)} ${JSON.stringify(args, (_, x) => (typeof x === "bigint" ? String(x) : x))}`);
        return (value as (...a: unknown[]) => unknown).apply(target, args);
      };
    },
  });
  return { rpc: spy as unknown as R.SolanaRpc, asked };
}

describe("the typed guess's page load", () => {
  test("the wallet's own guess is read on a pot with no answers, and the page model says it", async () => {
    const { w, at } = await guessOpened(false);
    const baker = await fundedWallet(w, 100n);
    expectOk(await place(w, baker, at, 120n * E8, P.SOL));
    rpc = startFakeRpc(w);
    const { rpc: reader, asked } = spied(rpc.url);
    const config = await configOf(w);
    const read = await loadPot(reader, config, at.pot, baker.address);
    if (read.kind !== "ready") throw new Error(`the pot did not load: ${read.kind}`);
    expect(read.data.mine).toHaveLength(1);
    expect(read.data.mine[0]!.guess).toBe(120n * E8);
    const entry = await P.potEntryPda(at.pot, baker.address, 0);
    expect(asked.some((line) => line.includes(entry))).toBe(true);
    const page = guessPageModel({
      pot: read.data.pot,
      cake: read.data.cake,
      chain: read.data.chain,
      entries: read.data.mine,
    })!;
    expect([page.mine?.text, page.mine?.money]).toEqual(["US$120", "1 SOL"]);
    // A wallet with no guess has none, and a visitor with no wallet is asked for no entry at all.
    const stranger = await fundedWallet(w, 10n);
    const none = await loadPot(reader, config, at.pot, stranger.address);
    expect(none.kind === "ready" && none.data.mine).toEqual([]);
    asked.length = 0;
    await loadPot(reader, config, at.pot, null);
    expect(asked.some((line) => line.includes(entry))).toBe(false);
  });

  test("hidden while off: with the format off or its source not public the loader reads nothing of the wallet", async () => {
    const { w, at } = await guessOpened(false);
    const baker = await fundedWallet(w, 100n);
    expectOk(await place(w, baker, at, 120n * E8, P.SOL));
    rpc = startFakeRpc(w);
    const config = await configOf(w);
    const entry = await P.potEntryPda(at.pot, baker.address, 0);
    const wallet = baker.address;
    // The format off (another config), and the format on with its source not public: the pot is hidden, the wallet's entry never asked for.
    const offWorld = await potWorld({ formats: 1 << R.Format.MultipleChoice });
    const closedWorld = await potWorld({ formats: 0b1_0000_1111, public: false });
    for (const c of [await configOf(offWorld), await configOf(closedWorld)]) {
      const { rpc: reader, asked } = spied(rpc.url);
      expect((await loadPot(reader, c, at.pot, wallet)).kind).toBe("hidden");
      expect(asked.some((line) => line.includes(entry))).toBe(false);
    }
  });
});
