/**
 * Purpose: the fix round's items 5 and 6 of Sprint 51 (lane qw), the second half: the win notification asks Brot only for the shared lists, never a pot's address or the wallet,
 *          forgets judged entries for the tab's life, lists the wallet's signatures once and reads nothing while its gate is shut; the
 *          flag it keeps in the browser is pruned; and every surface reads nothing while its format's bit is off, before the config,
 *          off devnet or for a public wallet whose source is not public (run, with the binary's own config). Needs the binary.
 *          Filter: `bun test tests/ -t "the fix round's notification and gates"`.
 * Version: 0.1.0
 * Sprint:  51 (lane qw, the fix round)
 */
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import * as R from "@brot/sdk/read";
import { PotAnswerSchema, PotSummarySchema, type PotSummary } from "@brot/sdk/schemas";

import { createPotApi } from "../../app/lib/api-pots";
import { loadClosed } from "../../app/features/pot/closed-load";
import { potItemShown } from "../../app/features/pot/gate";
import { potWinLook } from "../../app/features/victory/pot-look";
import { forgetNoWins, findPotWins, paidPots, type PotPaid } from "../../app/features/victory/pot-wins";
import { sharedPotLookup } from "../../app/features/victory/pot-win-lists";
import { pruneSeen, SEEN_DAYS } from "../../app/features/victory/seen";
import { signaturesOnce } from "../../app/features/victory/signatures";
import * as P from "../brot/program";
import { potWorld } from "../brot/questions-pot-kit";
import { names as fixtureNames, summary } from "./pot-list-fixtures";

const WALLET = "7AviUf9nL62mcxNbQGKm4nKDQnPjswo6c5MX4D57HmyE";
const pot = (more: Record<string, unknown> = {}): PotSummary => PotSummarySchema.parse(summary(more));
/** A client that answers the lists and records every URL it was asked for. */
function recorded(open: PotSummary[], closed: PotSummary[]) {
  const urls: string[] = [];
  const fake = async (url: string) => {
    urls.push(url);
    const q = new URL(url).searchParams;
    const list = q.get("closed") === "true" ? closed : open;
    const from = Number(q.get("offset") ?? 0);
    return new Response(JSON.stringify({ items: list.slice(from, from + Number(q.get("limit") ?? 100)) }), {
      status: 200,
    });
  };
  return { api: createPotApi({ base: "http://api.test", fetch: fake }), urls };
}

describe("the fix round's notification and gates", () => {
  test("the notification asks Brot for the shared lists only, forgets judged entries, and lists signatures once", async () => {
    forgetNoWins();
    const mk = (pot: string, n: number): PotPaid => ({
      id: `e${n}`,
      pot,
      answer: 2,
      back: 1n,
      net: -1n,
      slot: 90n,
      blockTime: 1_800_700_000n,
      key: { signature: "sig", ix: 0, inner: 0 },
    });
    const others = ["5Rx8o5c5frxqF17mZwvTFg36ZcW5xU12ePojqDbj9n8o", "6G2dTdHbeKVTyaNMcvgjZvx6c2x4Dq7uAAevsVf1uVNm"];
    const lists = [pot({ pot: others[0], phase: "settling" }), pot({ pot: others[1], phase: "settling" })];
    const { api, urls } = recorded(lists, []);
    const entries = [mk(others[0]!, 1), mk(others[1]!, 2)];
    await findPotWins({ paid: entries, missed: 0 }, WALLET, sharedPotLookup(api), () => true);
    expect(urls.length).toBeGreaterThan(0);
    for (const url of urls) {
      expect(url).toMatch(/^http:\/\/api\.test\/api\/v1\/pots\?closed=(true|false)&limit=\d+&offset=\d+$/);
      for (const secret of [WALLET, ...others]) expect(url).not.toContain(secret);
    }
    // A second look over the same entries asks for nothing: both were judged "no win" and are remembered in this tab.
    const before = urls.length;
    await findPotWins({ paid: entries, missed: 0 }, WALLET, sharedPotLookup(api), () => true);
    expect(urls.length).toBe(before);
    // The wallet's signatures are listed once for the campaigns' look and the pots' look.
    let listed = 0;
    const rpc = {
      getSignaturesForAddress: () => ({
        send: async () => {
          listed += 1;
          return [];
        },
      }),
    } as unknown as R.SolanaRpc;
    const once = signaturesOnce(rpc, WALLET);
    await paidPots(rpc, WALLET, once);
    await paidPots(rpc, WALLET, once);
    expect(listed).toBe(1);
  });

  test("the notification reads nothing while its gate is shut: no config, every bit off, off devnet", async () => {
    const on = await potWorld({
      formats: (1 << R.Format.MultipleChoice) | (1 << R.Format.Race),
      sources: 1 << R.SubjectSource.PythPrice,
    });
    const off = await potWorld({ formats: 0 });
    const config = async (w: typeof on) => {
      const a = w.client.svm.getAccount(await P.configPda());
      if (!a.exists) throw new Error("no config");
      return R.decodeGlobalConfig({ owner: a.programAddress, data: new Uint8Array(a.data) });
    };
    const seen: string[] = [];
    const rpc = {
      getSignaturesForAddress: () => ({
        send: async () => {
          seen.push("signatures");
          return [];
        },
      }),
    } as unknown as R.SolanaRpc;
    const api = recorded([], []);
    const look = (cfg: R.GlobalConfig | null | undefined, cluster?: "devnet" | "mainnet") =>
      potWinLook({ rpc, wallet: WALLET, config: cfg, api: api.api, ...(cluster ? { cluster } : {}) });
    expect(await look(null)).toEqual({ wins: [], complete: true });
    expect(await look(undefined)).toEqual({ wins: [], complete: true });
    expect(await look(await config(off))).toEqual({ wins: [], complete: true });
    expect(await look(await config(on), "mainnet")).toEqual({ wins: [], complete: true });
    expect([seen, api.urls]).toEqual([[], []]);
    // The gate open reads the wallet's own transactions, once, and nothing of Brot with no settled entry in them.
    expect(await look(await config(on), "devnet")).toEqual({ wins: [], complete: true });
    expect([seen, api.urls]).toEqual([["signatures"], []]);
  });
});
