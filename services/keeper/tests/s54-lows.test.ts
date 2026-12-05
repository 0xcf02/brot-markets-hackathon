/**
 * Purpose: two of Sprint 53's delta lows, closed in Sprint 54 (lane qs): L1, `clearUnread` clears BOTH counters of a pot's claim (the resolution's and the
 *          recount's: `||` stopped at the first and left the recount's hour running), and L7, the number of sends is ONE constant in ONE place for every sender
 *          (`MAX_SENDS`, read only by `sendsOf` in send.ts), and a transaction that was not confirmed within it says it may still land.
 * Version: 0.1.0
 * Sprint:  54 (lane qs)
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { generateKeyPairSigner } from "@solana/kit";
import { describe, expect, test } from "bun:test";

import { createCakeMemory } from "../src/cake-memory";
import { clearUnread, noteUnread, recountKey, unreadHeld } from "../src/claim-unread";
import { claimKey } from "../src/guess-radius";
import { DEFAULT_TIMING, MAX_SENDS, messageWith, sendsOf, signAndSend } from "../src/send";

const POT = "SysvarC1ock11111111111111111111111111111111";

describe("L1: a read that works starts BOTH hours again", () => {
  test("the resolution's counter and the recount's are both forgotten (the recount's was left running)", () => {
    const memory = createCakeMemory();
    const key = claimKey(POT, 100n);
    noteUnread(memory, key, 1_000);
    noteUnread(memory, recountKey(key), 2_000);
    expect(unreadHeld(memory).length).toBe(2);
    clearUnread(memory, key);
    expect(unreadHeld(memory)).toEqual([]);
    // a failed read three days later is a first failure, not the third day of an hour never cleared
    expect(noteUnread(memory, recountKey(key), 3 * 86_400_000)).toMatchObject({ count: 1, forMs: 0 });
  });

  test("a pot with only a recount counter, and a pot with only a resolution counter, are each cleared; one with none changes nothing", () => {
    const memory = createCakeMemory();
    const key = claimKey(POT, 100n);
    noteUnread(memory, recountKey(key), 5);
    clearUnread(memory, key);
    expect(unreadHeld(memory)).toEqual([]);
    noteUnread(memory, key, 5);
    clearUnread(memory, key);
    expect(unreadHeld(memory)).toEqual([]);
    clearUnread(memory, key);
    expect(unreadHeld(memory)).toEqual([]);
  });
});

describe("L7: one number of sends for every sender, in one place", () => {
  test("a timing without `maxSends` gets MAX_SENDS (12); a caller's own cap wins; the default timing names it", () => {
    expect(MAX_SENDS).toBe(12);
    expect(sendsOf({ rebroadcastMs: 0, maxWaitMs: 1 })).toBe(12);
    expect(sendsOf({ rebroadcastMs: 0, maxWaitMs: 1, maxSends: 3 })).toBe(3);
    expect(sendsOf(DEFAULT_TIMING)).toBe(12);
  });

  test("a sender whose timing names no cap sends 12 times, and its failure says the bytes may still land", async () => {
    const calls: string[] = [];
    const answer = (method: string, value: unknown) => () => {
      calls.push(method);
      return { send: async () => value };
    };
    const rpc = {
      sendTransaction: answer("sendTransaction", "sig"),
      getSignatureStatuses: answer("getSignatureStatuses", { value: [null] }),
      getBlockHeight: answer("getBlockHeight", 1n),
    };
    const payer = await generateKeyPairSigner();
    const message = messageWith(payer, [], { blockhash: "11111111111111111111111111111111" as never, lastValidBlockHeight: 1_000_000n });
    const landed = await signAndSend(rpc as never, message, { rebroadcastMs: 0, maxWaitMs: 60_000 });
    expect(calls.filter((c) => c === "sendTransaction").length).toBe(12);
    expect(!landed.ok && landed.error).toContain("12 sends (it may still land)");
    calls.length = 0;
    await signAndSend(rpc as never, message, { rebroadcastMs: 0, maxWaitMs: 60_000, maxSends: 2 });
    expect(calls.filter((c) => c === "sendTransaction").length).toBe(2);
  });

  test("no file of the keeper but send.ts sets a number of sends or reads MAX_SENDS (one constant, one place)", () => {
    const src = join(import.meta.dir, "..", "src");
    const files = readdirSync(src).filter((f) => f.endsWith(".ts") && f !== "send.ts");
    const offenders = files.filter((f) => /maxSends|MAX_SENDS/.test(readFileSync(join(src, f), "utf8")));
    expect(offenders).toEqual([]);
  });
});
