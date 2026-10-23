/**
 * Purpose: the bot's settings as the forms show them (ADMIN-API.md, "Settings"): each field's group, key, label, unit
 *          and a line on what it does, by group (gate, tickets, points, meet). The limits are never written here: the
 *          form reads them from GET /settings (`limits`, keyed "group.field"). Data only.
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
import type { Settings } from "./schemas";

export type SettingsGroup = keyof Settings;

export type SettingsField =
  | { kind: "number"; key: string; label: string; unit: string; help: string }
  | { kind: "toggle"; key: string; label: string; help: string }
  | { kind: "choice"; key: string; label: string; help: string; options: readonly { value: string; label: string }[] };

export const GATE_FIELDS: readonly SettingsField[] = [
  {
    kind: "number",
    key: "minAccountDays",
    label: "Minimum account age",
    unit: "days",
    help: "Discord accounts younger than this are held at the gate.",
  },
  {
    kind: "number",
    key: "raidJoins",
    label: "Raid: joins",
    unit: "joins",
    help: "This many joins inside the raid window count as a raid.",
  },
  {
    kind: "number",
    key: "raidSeconds",
    label: "Raid: window",
    unit: "seconds",
    help: "The window in which those joins are counted.",
  },
  {
    kind: "toggle",
    key: "autoLockdown",
    label: "Lock down on a raid",
    help: "Turn the lockdown on by itself when the bot sees a raid.",
  },
];

export const TICKET_FIELDS: readonly SettingsField[] = [
  {
    kind: "number",
    key: "perHour",
    label: "Tickets per hour",
    unit: "tickets",
    help: "The bot's limit on new tickets.",
  },
];

export const POINT_FIELDS: readonly SettingsField[] = [
  { kind: "number", key: "bugFixed", label: "Bug fixed", unit: "points", help: "Paid when a bug ticket is fixed." },
  {
    kind: "number",
    key: "securityFixed",
    label: "Security issue fixed",
    unit: "points",
    help: "Paid when a security ticket is fixed.",
  },
  { kind: "number", key: "ideaAdopted", label: "Idea adopted", unit: "points", help: "Paid when an idea is adopted." },
];

export const MEET_FIELDS: readonly SettingsField[] = [
  {
    kind: "choice",
    key: "language",
    label: "Language",
    help: "The language the transcription expects.",
    options: [
      { value: "pt", label: "Portuguese" },
      { value: "en", label: "English" },
      { value: "auto", label: "Detect it" },
    ],
  },
  {
    kind: "choice",
    key: "model",
    label: "Transcription model",
    help: "A larger model is more accurate and slower.",
    options: [
      { value: "small", label: "small" },
      { value: "medium", label: "medium" },
      { value: "large-v3-turbo", label: "large-v3-turbo" },
    ],
  },
  { kind: "toggle", key: "summary", label: "Write a summary", help: "Summarize each meeting after its transcript." },
  { kind: "toggle", key: "postToTeam", label: "Post to the team", help: "Post the summary in the team's channel." },
  { kind: "toggle", key: "emailPartners", label: "Email the partners", help: "Send the summary to the partners." },
  {
    kind: "number",
    key: "aloneMinutes",
    label: "Leave when alone after",
    unit: "minutes",
    help: "The recorder stops when it has been alone in the channel this long.",
  },
  { kind: "number", key: "maxHours", label: "Longest recording", unit: "hours", help: "A recording stops at this." },
  {
    kind: "number",
    key: "audioDays",
    label: "Keep the audio",
    unit: "days",
    help: "Counted from the end of the transcription; 0 deletes it as soon as the transcript exists.",
  },
];
