/**
 * Purpose: unknown events (QUESTION-FORMATS-SPEC 1.0.2 sections 9 and 18, item 10; Sprint 46, lane qs): the shared
 *          reader (src/unknown-events.ts) names an event its cluster does not know (a discriminator no list has, a
 *          known one at a size the SDK does not know, one past the size bound, a devnet event on mainnet) and keeps
 *          the rest; a failed transaction carries none; a known event with an enum value no variant names is a hard
 *          error. The keeper's watch (src/event-watch.ts) alerts once and hands the answer back unchanged, so the next
 *          known event is read: the second read's search finds its `CampaignResolved` past an unknown one.
 * Version: 0.1.0
 * Sprint:  46 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { getBase58Encoder, type Address } from "@solana/kit";
import { EVENTS, searchResolvedEvent, type SolanaRpc } from "@brot/sdk/read";

import { createAlerter } from "../src/alert";
import { keeperBuild, watchEvents } from "../src/event-watch";
import { readEvents, unknownDetail, unknownKey, type UnknownEvent } from "../src/unknown-events";
import { AT, knownEvent, landedTx, rawEvent, resolvedData, SIGNATURE, simulatedInner } from "./kit/events";

const C = AT(2);
const disc = (name: string) => EVENTS.find((e) => e.name === name)!;
const RESOLVED = knownEvent("CampaignResolved", resolvedData(C));
/** A discriminator no list names, a known one grown by 8 bytes, and a string past the size bound. */
const UNKNOWN = rawEvent(250, [1, 2, 3]);
const GROWN = rawEvent(
  disc("CampaignResolved").discriminator,
  new Array(disc("CampaignResolved").decoder.fixedSize + 8).fill(0),
);
const LONG = "2".repeat(1_500);
/** A devnet build's event (the question expansion's, 64 `PotCancelled`) at its own size, zero bytes. */
const POT_CANCELLED = rawEvent(64, new Array(disc("PotCancelled").decoder.fixedSize).fill(0));

describe("the shared reader of unknown events", () => {
  test("keeps the known events in order and names every other event of the program", () => {
    const { events, unknown } = readEvents(landedTx("a", [UNKNOWN, RESOLVED, GROWN, LONG]), "devnet");
    expect(events.map((e) => [e.name, e.key.innerIndex])).toEqual([["CampaignResolved", 1]]);
    expect(unknown.map((u) => [u.innerIndex, u.discriminator, u.length, u.why])).toEqual([
      [0, 250, 5, "not-decoded"],
      [2, disc("CampaignResolved").discriminator, disc("CampaignResolved").decoder.fixedSize + 10, "not-decoded"],
      [3, null, null, "not-decoded"],
    ]);
  });

  test("a devnet event is known on devnet and skipped on mainnet, whose build has none of the expansion's", () => {
    expect(readEvents(landedTx("b", [POT_CANCELLED]), "devnet")).toMatchObject({ unknown: [] });
    const mainnet = readEvents(landedTx("b", [POT_CANCELLED, RESOLVED]), "mainnet");
    expect(mainnet.events.map((e) => e.name)).toEqual(["CampaignResolved"]);
    expect(mainnet.unknown.map((u) => [u.discriminator, u.why])).toEqual([[64, "not-on-cluster"]]);
  });

  test("a failed transaction carries no event, known or not (the decoder's rule 1)", () => {
    expect(readEvents(landedTx("c", [UNKNOWN, RESOLVED], true), "devnet")).toEqual({ events: [], unknown: [] });
  });

  test("a known event with an enum value no variant names is a hard error, never a skip or a guess", () => {
    const bytes = new Uint8Array(getBase58Encoder().encode(RESOLVED));
    bytes[2 + 40] = 99; // the payload's `kind` byte, after the campaign (32) and `seq` (8)
    const bad = rawEvent(bytes[1]!, [...bytes.slice(2)]);
    expect(() => readEvents(landedTx("d", [bad]), "devnet")).toThrow();
  });

  test("the alert's key is one per kind of unknown event, and its detail names no byte of it", () => {
    const [u] = readEvents(landedTx("e", [UNKNOWN]), "devnet").unknown as [UnknownEvent];
    expect(unknownKey(u)).toBe("250:5:not-decoded");
    expect(unknownDetail(u, "devnet")).toEqual({
      ...{ cluster: "devnet", discriminator: 250, bytes: 5, why: "not-decoded", signature: SIGNATURE("e") },
      ...{ ix_index: 0, inner_index: 0 },
    });
  });
});

/** An RPC whose simulations and transactions carry an unknown event before a known one. */
function fakeRpc() {
  const send = <T>(value: T) => ({ send: async () => value });
  const simulation = {
    context: { slot: 5n },
    value: { err: null, logs: [], innerInstructions: simulatedInner([UNKNOWN, RESOLVED]) },
  };
  return {
    simulation,
    rpc: {
      simulateTransaction: () => send(simulation),
      getSignaturesForAddress: () => send([{ signature: SIGNATURE("f"), err: null }]),
      getTransaction: () => send(landedTx("f", [UNKNOWN, RESOLVED])),
      getSlot: () => send(7n),
    } as unknown as SolanaRpc,
  };
}

describe("the keeper's watch", () => {
  test("alerts once on an unknown event, hands the answer back unchanged, and the next known event is read", async () => {
    const lines: string[] = [];
    const alerter = createAlerter({ now: () => 0, emit: (line) => lines.push(line) });
    const seen: UnknownEvent[] = [];
    const { rpc, simulation } = fakeRpc();
    const watched = watchEvents(rpc, "devnet", (u) => {
      seen.push(u);
      alerter.alert("unknown_event", unknownKey(u), unknownDetail(u, "devnet"));
    });
    const first = await watched.simulateTransaction("AA" as never, {} as never).send();
    await watched.simulateTransaction("AA" as never, {} as never).send();
    expect(first).toBe(simulation as never);
    const search = await searchResolvedEvent(watched, C as Address);
    expect(String(search.found?.campaign)).toBe(C);
    expect(await watched.getSlot().send()).toBe(7n);
    expect(seen.map((u) => u.discriminator)).toEqual([250, 250, 250]);
    expect(lines.length).toBe(1);
    expect(JSON.parse(lines[0]!)).toMatchObject({ event: "alert", kind: "unknown_event", key: "250:5:not-decoded" });
  });

  test("the keeper's build follows KEEPER_CLUSTER through the SDK's one mapper", () => {
    expect([keeperBuild("devnet"), keeperBuild("local"), keeperBuild("mainnet")]).toEqual([
      "devnet",
      "devnet",
      "mainnet",
    ]);
  });
});
