/**
 * Purpose: the read API's history skips an event its build does not know (QUESTION-FORMATS-SPEC 1.0.2 sections 9 and
 *          18, item 10; Sprint 46, lane qs): an unknown discriminator is skipped and handed to the alert, which fires once
 *          in its window, and the next known event is kept for the leaderboard; a known event with an enum value no
 *          variant names never reaches it, and since the fix round is alerted (`undecodable_event`, with its campaign
 *          and seq) while its transaction's other events are kept; and the API's build comes from API_CLUSTER through
 *          the SDK's one mapper. No cluster.
 * Version: 0.2.0 (the fix round: the undecodable alerted, red team L3)
 * Sprint:  46 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { getBase58Encoder } from "@solana/kit";
import type { RpcTransaction, SolanaRpc } from "@brot/sdk/read";

import { createAlerter } from "../../keeper/src/alert";
import { unknownDetail, unknownKey, type UnknownEvent } from "../../keeper/src/unknown-events";
import { AT, knownEvent, landedTx, rawEvent, resolvedData } from "../../keeper/tests/kit/events";
import { loadApiConfig } from "../src/config";
import { createHistory } from "../src/history";

const C = AT(2);
const UNKNOWN = rawEvent(251, [1]);
const RESOLVED = knownEvent("CampaignResolved", resolvedData(C, { outcome: 2 }));

/** An RPC listing `txs` newest first, each read back as written. */
function chainOf(txs: RpcTransaction[]) {
  const send = <T>(value: T) => ({ send: async () => value });
  return {
    getSignaturesForAddress: (_: string, config: { before?: string }) =>
      send(
        config.before ? [] : [...txs].reverse().map((tx) => ({ signature: tx.transaction.signatures[0], err: null })),
      ),
    getTransaction: (sig: string) => send(txs.find((tx) => tx.transaction.signatures[0] === sig) ?? null),
  } as unknown as SolanaRpc;
}

describe("the read API's history and unknown events", () => {
  test("an unknown event is skipped, the alert fires once, and the next known event is kept", async () => {
    const lines: string[] = [];
    const alerter = createAlerter({ now: () => 0, emit: (line) => lines.push(line) });
    const txs = [landedTx("a", [UNKNOWN, RESOLVED])];
    const history = createHistory(chainOf(txs), {
      onUnknown: (u) => void alerter.alert("unknown_event", unknownKey(u), unknownDetail(u, "devnet")),
    });
    await history.refresh();
    expect(history.events().map((e) => [e.name, e.key.innerIndex])).toEqual([["CampaignResolved", 1]]);
    txs.push(landedTx("b", [UNKNOWN]));
    await history.refresh();
    expect([history.complete(), history.skipped(), lines.length]).toEqual([true, 0, 1]);
    expect(JSON.parse(lines[0]!)).toMatchObject({ kind: "unknown_event", discriminator: 251, why: "not-decoded" });
  });

  test("a known event with an enum value no variant names never reaches the leaderboard, and is alerted", async () => {
    const bytes = new Uint8Array(getBase58Encoder().encode(RESOLVED));
    bytes[2 + 40] = 99; // `kind`
    const lines: string[] = [];
    const alerter = createAlerter({ now: () => 0, emit: (line) => lines.push(line) });
    const kindOf = (u: UnknownEvent) => (u.why === "undecodable" ? "undecodable_event" : "unknown_event");
    const history = createHistory(chainOf([landedTx("c", [rawEvent(bytes[1]!, [...bytes.slice(2)]), RESOLVED])]), {
      onUnknown: (u) => void alerter.alert(kindOf(u), unknownKey(u), unknownDetail(u, "devnet")),
    });
    for (let i = 0; i < 5; i++) await history.refresh();
    // The transaction's other event is kept; the bad one is named once, with its campaign and seq.
    expect([history.events().map((e) => e.name), history.skipped(), lines.length]).toEqual([
      ["CampaignResolved"],
      0,
      1,
    ]);
    expect(JSON.parse(lines[0]!)).toMatchObject({
      kind: "undecodable_event",
      why: "undecodable",
      campaign: C,
      seq: "3",
    });
  });

  test("the build: devnet's for both of API_CLUSTER's names", () => {
    const at = (name: string) => loadApiConfig({ API_RPC_URL: "https://rpc.example.test", API_CLUSTER: name }).build;
    expect([at("devnet"), at("local")]).toEqual(["devnet", "devnet"]);
  });
});
