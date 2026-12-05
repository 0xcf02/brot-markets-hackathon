/**
 * Purpose: unknown events (QUESTION-FORMATS-SPEC 1.0.2 sections 9 and 18, item 10; Sprint 46, lane qs): the shared
 *          reader (src/unknown-events.ts) names an event its cluster does not know (a discriminator no list has, a
 *          known one at a size the SDK does not know, one past the size bound, a devnet event on mainnet) and keeps
 *          the rest; a failed transaction carries none; a known event with an enum value no variant names is named
 *          `undecodable` with its conventional campaign and seq, its transaction's other events read (the fix round,
 *          red team H2), and the convention holds for every campaign event the SDK lists. The keeper's watch
 *          (src/event-watch.ts) alerts once and hands the answer back unchanged, so the next known event is read: the
 *          second read's search finds its `CampaignResolved` past an unknown one. Since Sprint 47, the Cake's events:
 *          their campaign is the owner after the Cake, never with a seq, and `CakeReleased` names none.
 * Version: 0.4.0 (Sprint 57, A4: a mainnet service reads the expansion's events ahead; 0.3.0, Sprint 47: the Cake's events; 0.2.0, the fix round: the undecodable named; the convention)
 * Sprint:  46 (lane qs); 47 (lane qs); 57 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { getAddressEncoder, getBase58Encoder, type Address } from "@solana/kit";
import { clusterReadsEvent, EVENTS, searchResolvedEvent, type SolanaRpc } from "@brot/sdk/read";

import { createAlerter } from "../src/alert";
import { keeperBuild, watchEvents } from "../src/event-watch";
import { OFF_CONVENTION, readEvents, unknownDetail, unknownKey, type UnknownEvent } from "../src/unknown-events";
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

  test("a mainnet service reads the expansion's events ahead (Sprint 57, A4), and still names what the SDK does not decode", () => {
    expect(readEvents(landedTx("b", [POT_CANCELLED]), "devnet")).toMatchObject({ unknown: [] });
    const mainnet = readEvents(landedTx("b", [POT_CANCELLED, RESOLVED, UNKNOWN]), "mainnet");
    expect(mainnet.events.map((e) => e.name)).toEqual(["PotCancelled", "CampaignResolved"]);
    expect(mainnet.unknown.map((u) => [u.discriminator, u.why])).toEqual([[250, "not-decoded"]]);
    // Nothing is "not on the cluster" any more: the read list holds every event the SDK decodes, on either cluster.
    for (const e of EVENTS) expect([e.name, clusterReadsEvent("mainnet", e.discriminator)]).toEqual([e.name, true]);
    // The old mainnet program's own events read the same on both: the read list changes nothing for them.
    const own = landedTx("o", [RESOLVED]);
    expect(readEvents(own, "mainnet")).toEqual(readEvents(own, "devnet"));
  });

  test("a failed transaction carries no event, known or not (the decoder's rule 1)", () => {
    expect(readEvents(landedTx("c", [UNKNOWN, RESOLVED], true), "devnet")).toEqual({
      ...{ events: [], unknown: [], undecodable: [] },
    });
  });

  test("a known event with an enum value no variant names is named undecodable, never guessed; the rest is read", () => {
    const bytes = new Uint8Array(getBase58Encoder().encode(RESOLVED));
    bytes[2 + 40] = 99; // the payload's `kind` byte, after the campaign (32) and `seq` (8)
    const bad = rawEvent(bytes[1]!, [...bytes.slice(2)]);
    const read = readEvents(landedTx("d", [bad, RESOLVED]), "devnet");
    expect(read.events.map((e) => [e.name, e.key.innerIndex])).toEqual([["CampaignResolved", 1]]);
    expect(read.unknown).toEqual([]);
    expect(read.undecodable.map((u) => [u.innerIndex, u.why, u.campaign, u.seq])).toEqual([[0, "undecodable", C, 3n]]);
    expect(unknownDetail(read.undecodable[0]!, "devnet")).toMatchObject({ campaign: C, seq: "3" });
  });

  test("every campaign event the SDK lists opens with its campaign, then its seq: the place the candidates read", () => {
    const campaign = AT(7);
    const seq = new Uint8Array(8);
    new DataView(seq.buffer).setBigUint64(0, 41n, true);
    const head = [...getAddressEncoder().encode(campaign as Address), ...seq];
    const [checked, off] = [[] as string[], [] as string[]];
    for (const e of EVENTS) {
      const size = "fixedSize" in e.decoder ? (e.decoder.fixedSize as number) : 400;
      const bytes = new Uint8Array([...head, ...new Array(Math.max(0, size - 40)).fill(0)]);
      const data = e.decoder.decode(bytes) as Record<string, unknown>;
      const keys = Object.keys(data);
      if (!keys.includes("campaign")) continue;
      const holds = keys[0] === "campaign" && keys[1] === "seq" && String(data["campaign"]) === campaign;
      (holds && data["seq"] === 41n ? checked : off).push(e.name);
    }
    expect(checked.length).toBeGreaterThan(20);
    expect(off).toEqual([...OFF_CONVENTION]);
    // The exception's candidates are never read: its first bytes are the pool window, not the campaign.
    const closed = EVENTS.find((e) => e.name === "PoolWindowClosed")!;
    const grown = rawEvent(closed.discriminator, new Array(closed.decoder.fixedSize + 8).fill(1));
    expect(readEvents(landedTx("w", [grown]), "devnet").unknown[0]).toMatchObject({ campaign: null, seq: null });
  });

  test("the Cake's events name the owner after the Cake and never a seq; CakeReleased names none (Sprint 47)", () => {
    const [cake, owner] = [AT(4), AT(5)];
    const resolved = knownEvent("CakeResolved", {
      ...{ cake, owner, seq: 41n, state: 1, winners: 1, voidReason: 0, infoAt: 0n, eventAt: 0n, measured: 0n },
      ...{ radius: 0n, resolvedAt: 0n, resolvedSlot: 0n },
    });
    const bytes = new Uint8Array(getBase58Encoder().encode(resolved));
    expect(readEvents(landedTx("k", [resolved]), "devnet").events.map((e) => e.name)).toEqual(["CakeResolved"]);
    // On mainnet, which has none of the Cake's events yet: read ahead (Sprint 57, A4), as on devnet, owner and all.
    const zeroed = (name: string) =>
      rawEvent(disc(name).discriminator, new Array(disc(name).decoder.fixedSize).fill(0));
    const [created, recorded, released] = ["CakeCreated", "CakeRecorded", "CakeReleased"].map(zeroed);
    const cakeTx = landedTx("l", [resolved, created!, recorded!, released!]);
    const mainnet = readEvents(cakeTx, "mainnet");
    expect(mainnet).toEqual(readEvents(cakeTx, "devnet"));
    expect([mainnet.unknown, mainnet.undecodable]).toEqual([[], []]);
    expect(mainnet.events.map((e) => e.name)).toEqual(["CakeResolved", "CakeCreated", "CakeRecorded", "CakeReleased"]);
    // An undecodable one (a `CakeState` of 9): named with its owner, never the Cake, and no seq.
    bytes[2 + 32 + 32 + 8] = 9;
    const bad = readEvents(landedTx("m", [rawEvent(bytes[1]!, [...bytes.slice(2)])]), "devnet").undecodable;
    expect(bad.map((u) => [u.discriminator, u.campaign, u.seq])).toEqual([[51, owner, null]]);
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

  test("a mainnet keeper's watch is quiet on an expansion event and still alerts on one nobody decodes (Sprint 57, A4)", async () => {
    const seen: UnknownEvent[] = [];
    const send = <T>(value: T) => ({ send: async () => value });
    const rpc = {
      getTransaction: () => send(landedTx("g", [POT_CANCELLED, UNKNOWN, RESOLVED])),
    } as unknown as SolanaRpc;
    await watchEvents(rpc, keeperBuild("mainnet"), (u) => void seen.push(u))
      .getTransaction("g" as never)
      .send();
    expect(seen.map((u) => [u.discriminator, u.why])).toEqual([[250, "not-decoded"]]);
  });

  test("the keeper's build follows KEEPER_CLUSTER through the SDK's one mapper", () => {
    expect([keeperBuild("devnet"), keeperBuild("local"), keeperBuild("mainnet")]).toEqual([
      "devnet",
      "devnet",
      "mainnet",
    ]);
  });
});
