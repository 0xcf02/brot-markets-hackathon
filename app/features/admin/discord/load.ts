/**
 * Purpose: what each page of the Bot-Discord tab reads from the bot, on the server only and after the guard: one call
 *          per answer through client.ts (loopback, the token as a bearer, never cached, checked against its schema).
 *          A page gets the data or a named failure to show (bot-unavailable.tsx); the browser never sees the bot's
 *          address or token, only the rendered page. The lists ask for the contract's larger pages (200 tickets, 50
 *          awards and meetings, 200 history entries).
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
import "server-only";

import type { z } from "zod";

import { requireAdminSession } from "../access/guard";
import { adminSettings } from "../access/settings";
import { callBot, type BotResult } from "./client";
import {
  AuditSchema,
  InvitesSchema,
  MeetingDetailSchema,
  MeetingsSchema,
  OverviewSchema,
  PointsSchema,
  SettingsReadSchema,
  TextsSchema,
  TicketsSchema,
  type TicketStatus,
} from "./schemas";

async function read<T>(path: `/${string}`, schema: z.ZodType<T>): Promise<BotResult<T>> {
  await requireAdminSession();
  return callBot(adminSettings()?.bot ?? null, path, schema);
}

export const loadOverview = () => read("/overview", OverviewSchema);
export const loadSettings = () => read("/settings", SettingsReadSchema);
export const loadTickets = (status: TicketStatus) => read(`/tickets?status=${status}&limit=200`, TicketsSchema);
export const loadInvites = () => read("/invites", InvitesSchema);
export const loadPoints = () => read("/points?limit=50", PointsSchema);
export const loadTexts = () => read("/texts", TextsSchema);
export const loadMeetings = () => read("/meetings?limit=50", MeetingsSchema);
export const loadMeeting = (id: number) => read(`/meetings/${id}`, MeetingDetailSchema);
export const loadAudit = () => read("/audit?limit=200", AuditSchema);
