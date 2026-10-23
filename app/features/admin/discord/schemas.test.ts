/**
 * Purpose: the Bot-Discord tab's pure parts: every answer shape of ADMIN-API.md parses (test-samples.ts) and a broken
 *          one is refused; the bodies the write routes accept, with their limits; the actor's text and its encoded
 *          header; the summary's Markdown read as text only; a meeting's length and a transcript line's offset.
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
import { describe, expect, test } from "bun:test";

import { ACTOR, actorHeader, actorOf } from "./actor";
import { AwardBodySchema, InviteBodySchema, MeetingIdSchema, SettingsPatchSchema, TextBodySchema } from "./bodies";
import { duration, offset } from "./format";
import { parseSummary, spans } from "./markdown";
import * as S from "./schemas";
import { SAMPLES } from "./test-samples";

const WALLET = "4Evdawm5YNEhScXzocBmmVmaHtJti4tNa85xZrKfaWHn";

describe("the bot's answers", () => {
  test("each shape of the contract parses", () => {
    const pairs: [{ safeParse: (v: unknown) => { success: boolean } }, unknown][] = [
      [S.OverviewSchema, SAMPLES.overview],
      [S.SettingsReadSchema, SAMPLES.settings],
      [S.LockdownSchema, SAMPLES.lockdown],
      [S.TicketsSchema, SAMPLES.tickets],
      [S.InvitesSchema, SAMPLES.invites],
      [S.InviteCreatedSchema, SAMPLES.inviteCreated],
      [S.PointsSchema, SAMPLES.points],
      [S.PointsAwardedSchema, SAMPLES.pointsAwarded],
      [S.MembersSchema, SAMPLES.members],
      [S.TextsSchema, SAMPLES.texts],
      [S.MeetingsSchema, SAMPLES.meetings],
      [S.MeetingDetailSchema, SAMPLES.meeting],
      [S.AuditSchema, SAMPLES.audit],
    ];
    for (const [schema, sample] of pairs) expect(schema.safeParse(sample).success).toBe(true);
  });

  test("a ticket carries its status in words; a missing or mistyped field is refused, an added one dropped", () => {
    const parsed = S.TicketsSchema.parse(SAMPLES.tickets);
    expect(parsed.tickets[0].statusLabel).toBe("Fixed on devnet");
    const noLabel: Record<string, unknown> = { ...SAMPLES.tickets.tickets[0] };
    delete noLabel.statusLabel;
    expect(S.TicketsSchema.safeParse({ ...SAMPLES.tickets, tickets: [noLabel] }).success).toBe(false);
    expect(S.OverviewSchema.safeParse({ ...SAMPLES.overview, gateway: "online" }).success).toBe(false);
    expect(S.MeetingSchema.safeParse({ ...SAMPLES.meetings.meetings[0], startedAt: "today" }).success).toBe(false);
    const extra = S.LockdownSchema.parse({ lockdown: false, since: 1 });
    expect(extra).toEqual({ lockdown: false });
  });

  test("a refusal's body", () => {
    expect(S.BotErrorSchema.parse({ error: "invalid", field: "gate.raidJoins", message: "Too low." })).toMatchObject({
      field: "gate.raidJoins",
    });
  });
});

describe("the bodies the routes accept", () => {
  test("a settings patch: known fields only, whole numbers, something to change", () => {
    expect(SettingsPatchSchema.safeParse({ gate: { raidJoins: 15 } }).success).toBe(true);
    expect(SettingsPatchSchema.safeParse({ meet: { model: "large-v3-turbo", summary: false } }).success).toBe(true);
    for (const bad of [{}, { gate: {} }, { gate: { raidJoins: 1.5 } }, { gate: { nope: 1 } }, { other: {} }])
      expect(SettingsPatchSchema.safeParse(bad).success).toBe(false);
    expect(SettingsPatchSchema.safeParse({ meet: { language: "fr" } }).success).toBe(false);
  });

  test("invites, awards, texts and meeting ids at the contract's limits", () => {
    expect(InviteBodySchema.safeParse({ label: "Partner X" }).success).toBe(true);
    expect(InviteBodySchema.safeParse({ label: "x".repeat(61) }).success).toBe(false);
    expect(InviteBodySchema.safeParse({ label: "x", ownerId: "abc" }).success).toBe(false);
    const award = { userId: "100000000000000001", delta: -1000, reason: "Duplicate" };
    expect(AwardBodySchema.safeParse(award).success).toBe(true);
    for (const delta of [0, 1001, 2.5]) expect(AwardBodySchema.safeParse({ ...award, delta }).success).toBe(false);
    expect(AwardBodySchema.safeParse({ ...award, reason: "  a " }).success).toBe(false);
    expect(TextBodySchema.safeParse({ title: "T", body: "x".repeat(4000) }).success).toBe(true);
    expect(TextBodySchema.safeParse({ title: "T", body: "x".repeat(4001) }).success).toBe(false);
    expect(MeetingIdSchema.safeParse("42")).toMatchObject({ success: true, data: 42 });
    for (const id of ["0", "-1", "07", "1e3", "abc", "1.5"]) expect(MeetingIdSchema.safeParse(id).success).toBe(false);
  });
});

describe("the actor", () => {
  test("the role and the short wallet, or Team; inside the contract's 60 characters", () => {
    expect(actorOf(WALLET, "CTO")).toBe("CTO · 4Evd…aWHn");
    expect(actorOf(WALLET, null)).toBe("Team · 4Evd…aWHn");
    const longest = actorOf(WALLET, "Head Baker · COO & CLO (ops) ./-".padEnd(40, "x"));
    expect(ACTOR.test(longest)).toBe(true);
  });

  test("the header is the actor URL-encoded, ASCII only, and decodes back to it", () => {
    const sent = actorHeader(actorOf(WALLET, "Diretora de Operações"));
    expect(sent).toBe(encodeURIComponent("Diretora de Operações · 4Evd…aWHn"));
    expect(/^[\x21-\x7e]+$/.test(sent)).toBe(true);
    expect(decodeURIComponent(sent)).toBe("Diretora de Operações · 4Evd…aWHn");
    expect(() => new Headers({ "x-brot-actor": sent })).not.toThrow();
  });
});

describe("the summary and the times", () => {
  test("headings, lists and paragraphs; bold and code; markup stays text", () => {
    const blocks = parseSummary("# Resumo\n\nUma linha\ncontinua.\n\n- **um**\n- `dois`\n1. três\n### Fim ##");
    expect(blocks).toEqual([
      { kind: "heading", level: 1, text: "Resumo" },
      { kind: "paragraph", text: "Uma linha continua." },
      { kind: "list", ordered: false, items: ["**um**", "`dois`"] },
      { kind: "list", ordered: true, items: ["três"] },
      { kind: "heading", level: 3, text: "Fim" },
    ]);
    expect(spans("a **b** `c` **d")).toEqual([
      { kind: "text", text: "a " },
      { kind: "bold", text: "b" },
      { kind: "text", text: " " },
      { kind: "code", text: "c" },
      { kind: "text", text: " **d" },
    ]);
    expect(parseSummary("<script>alert(1)</script>")).toEqual([
      { kind: "paragraph", text: "<script>alert(1)</script>" },
    ]);
  });

  test("lengths and offsets", () => {
    expect([duration(45), duration(750), duration(3_900)]).toEqual(["45s", "12m 30s", "1h 05m"]);
    expect([offset(0), offset(462_000), offset(4_510_000)]).toEqual(["00:00", "07:42", "75:10"]);
  });
});
