/**
 * Purpose: one answer of each shape ADMIN-API.md gives, written by hand from the contract with made-up members and
 *          times, for the tests of the schemas and the routes. Test data only; nothing here is a real member.
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
const T = 1_792_000_000_000;
const ana = { id: "100000000000000001", name: "Ana" };
const bob = { id: "100000000000000002", name: null };

export const MEETING = {
  ...{ id: 7, title: "Weekly sync", channelName: "team-voice", startedAt: T, endedAt: T + 1_830_000 },
  ...{ status: "done", durationS: 1830, speakers: [ana, bob], hasSummary: true, error: null, startedBy: ana },
};

export const SETTINGS = {
  gate: { minAccountDays: 7, raidJoins: 10, raidSeconds: 60, autoLockdown: false },
  tickets: { perHour: 5 },
  points: { bugFixed: 10, securityFixed: 50, ideaAdopted: 20 },
  meet: {
    ...{ language: "pt", model: "medium", summary: true, postToTeam: true, emailPartners: true },
    ...{ aloneMinutes: 3, maxHours: 4, audioDays: 30 },
  },
};

export const SAMPLES = {
  overview: {
    release: "abc123",
    startedAt: T,
    gateway: "ready",
    modules: { tickets: true, invites: true, gate: true, points: true, meet: true, summary: false },
    lockdown: null,
    counts: { ticketsOpen: 3, ticketsClosed: 9, trackedLinks: 2, trackedJoins: 41, pointHolders: 12, meetings: 4 },
    activeMeeting: { ...MEETING, status: "recording", endedAt: null },
  },
  settings: {
    settings: SETTINGS,
    limits: { "gate.raidJoins": { min: 3, max: 500 }, "meet.audioDays": { min: 0, max: 365 } },
    updatedAt: T,
    updatedBy: "CTO · 4Evd…aWHn",
  },
  lockdown: { lockdown: true },
  tickets: {
    tickets: [
      {
        ...{ id: 12, kind: "bug", status: "fixed_devnet", statusLabel: "Fixed on devnet", title: "Join button" },
        ...{ author: ana, url: "https://discord.com/channels/1/2/3", createdAt: T, updatedAt: T + 1, closedAt: null },
      },
    ],
    counts: { open: 1, closed: 0, byStatus: { fixed_devnet: 1 } },
  },
  invites: {
    links: [
      {
        ...{ code: "abcd", url: "https://discord.gg/abcd", label: "Partner X", owner: null, createdBy: ana },
        ...{ createdAt: T, joined: 10, stayed: 8, left: 2, rejoins: 1 },
      },
    ],
    untracked: 4,
  },
  inviteCreated: {
    link: {
      ...{ code: "efgh", url: "https://discord.gg/efgh", label: "New", owner: bob, createdBy: ana },
      ...{ createdAt: T, joined: 0, stayed: 0, left: 0, rejoins: 0 },
    },
  },
  points: {
    leaderboard: [{ person: ana, total: 60, rank: 1 }],
    recent: [{ person: ana, delta: -10, reason: "Duplicate report", ref: "ticket 12", by: null, at: T }],
    pays: SETTINGS.points,
  },
  pointsAwarded: { total: 70 },
  members: { members: [{ id: ana.id, name: "Ana", username: "ana" }] },
  texts: {
    texts: [
      {
        ...{ key: "welcome", channel: { id: "200000000000000001", name: "welcome" }, messageId: "300000000000000001" },
        ...{ url: "https://discord.com/channels/1/2/3", title: "Welcome", body: "Hello, bakers." },
      },
      { key: "beta", channel: null, messageId: null, url: null, title: "Beta", body: "Soon." },
    ],
  },
  meetings: { meetings: [MEETING] },
  meeting: {
    meeting: MEETING,
    summary: "## Decisões\n- Lançar na terça",
    lines: [{ atMs: 462_000, speaker: ana, text: "Bom dia." }],
  },
  audit: { entries: [{ id: 1, at: T, actor: "Discord · Ana", action: "lockdown.on", detail: "raid" }] },
};
