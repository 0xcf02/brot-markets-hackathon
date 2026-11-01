/**
 * Purpose: brot-rpc's country gate covers every opening and every join but the seeder's (Sprint 37 lane s37c's fix
 *          round, diff-audit M-1; the seeder's left out by D1 of 2026-11-01): from a listed country each of
 *          `user_open_campaign`, `user_open_with_credit`, `house_open_campaign`, `user_join_campaign`,
 *          `sponsor_join_campaign`, `sponsor_add_prize`, `user_join_with_voucher` and `fornada_buy_ticket` is refused,
 *          and a settlement and `seeder_join_campaign` are not; every number is the IDL's; the co-created openings are
 *          the gated openings but the house's. And the relay's USDC mints against its upstream's cluster: on mainnet
 *          Circle's only, an unreadable genesis refused when a mint is set.
 * Version: 0.1.1 (Sprint 36 lane s36f1: the seeder's join left out, D1)
 * Sprint:  37 (V1 switch-on), lane s37c; 36 (lane s36f1)
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PROGRAM_ID, USDC_MAINNET_MINT } from "@brot/sdk/read";

import { MAINNET_GENESIS, mintsProblem } from "../src/config";
import {
  CO_CREATED_OPENINGS,
  GATED,
  HOUSE_OPEN_CAMPAIGN,
  JOINS,
  OPENINGS,
  UNGATED_JOINS,
  USER_OPEN_WITH_CREDIT,
} from "../src/instructions";
import { REFUSED } from "../src/relay";
import { ix, setup, wire } from "./kit";

const IDL = JSON.parse(readFileSync(join(import.meta.dir, "../../../packages/sdk/src/idl/brot_markets.json"), "utf8"));
const number = (name: string) =>
  IDL.instructions.find((i: { name: string }) => i.name === name).discriminant.value as number;
const NAMES = {
  openings: ["UserOpenCampaign", "UserOpenWithCredit", "HouseOpenCampaign"],
  joins: [
    "UserJoinCampaign",
    "SponsorJoinCampaign",
    "SponsorAddPrize",
    "SeederJoinCampaign",
    "UserJoinWithVoucher",
    "FornadaBuyTicket",
  ],
};
const SEND = { encoding: "base64" };

describe("the relay's country gate, v5", () => {
  test("the sets are the IDL's numbers, and one feeds the other", () => {
    expect([...OPENINGS].sort()).toEqual(NAMES.openings.map(number).sort());
    expect([...JOINS].sort()).toEqual(NAMES.joins.map(number).sort());
    expect([USER_OPEN_WITH_CREDIT, HOUSE_OPEN_CAMPAIGN]).toEqual([
      number("UserOpenWithCredit"),
      number("HouseOpenCampaign"),
    ]);
    expect([...CO_CREATED_OPENINGS].every((n) => OPENINGS.has(n) && GATED.has(n))).toBe(true);
    expect(CO_CREATED_OPENINGS.has(HOUSE_OPEN_CAMPAIGN)).toBe(false);
    // D1 of 2026-11-01: every opening and every join but the seeder's.
    expect([...UNGATED_JOINS]).toEqual([number("SeederJoinCampaign")]);
    expect(GATED.size).toBe(OPENINGS.size + JOINS.size - 1);
    expect(GATED.has(number("SeederJoinCampaign"))).toBe(false);
    expect(GATED.has(number("UserJoinWithVoucher"))).toBe(true);
  });

  test.each([...NAMES.openings, ...NAMES.joins.filter((n) => n !== "SeederJoinCampaign")].map((n) => [n]))(
    "%s is refused from a listed country",
    async (name) => {
      const relay = setup({ env: { GEO_BLOCK_COUNTRIES: "XX" }, answer: () => ({ result: "sig" }) });
      const tx = wire([ix(PROGRAM_ID, number(name))]);
      expect((await relay.call("sendTransaction", [tx, SEND], { "cf-ipcountry": "XX" })).json.error.code).toBe(
        REFUSED.country,
      );
      expect((await relay.call("sendTransaction", [tx, SEND], { "cf-ipcountry": "BR" })).json.result).toBe("sig");
    },
  );

  test("a settlement is not gated", async () => {
    const relay = setup({ env: { GEO_BLOCK_COUNTRIES: "XX" }, answer: () => ({ result: "sig" }) });
    const settle = wire([ix(PROGRAM_ID, number("SettleEntry"))]);
    expect((await relay.call("sendTransaction", [settle, SEND], { "cf-ipcountry": "XX" })).json.result).toBe("sig");
  });

  test("the seeder's join is not gated (D1 of 2026-11-01), alone or with a gated join it is not", async () => {
    const relay = setup({ env: { GEO_BLOCK_COUNTRIES: "XX" }, answer: () => ({ result: "sig" }) });
    const seeder = wire([ix(PROGRAM_ID, number("SeederJoinCampaign"))]);
    expect((await relay.call("sendTransaction", [seeder, SEND], { "cf-ipcountry": "XX" })).json.result).toBe("sig");
    // A transaction that also holds a gated join is still refused.
    const both = wire([ix(PROGRAM_ID, number("SeederJoinCampaign")), ix(PROGRAM_ID, number("UserJoinCampaign"))]);
    expect((await relay.call("sendTransaction", [both, SEND], { "cf-ipcountry": "XX" })).json.error.code).toBe(
      REFUSED.country,
    );
  });

  test("the USDC mints against the upstream's cluster", () => {
    const devnetMint = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";
    expect(mintsProblem(null, new Set())).toBeNull();
    expect(mintsProblem(MAINNET_GENESIS, new Set([USDC_MAINNET_MINT]))).toBeNull();
    expect(mintsProblem(MAINNET_GENESIS, new Set([USDC_MAINNET_MINT, devnetMint]))).toContain("Circle's USDC only");
    expect(mintsProblem("EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG", new Set([devnetMint]))).toBeNull();
    expect(mintsProblem(null, new Set([USDC_MAINNET_MINT]))).toContain("could not be read");
  });
});
