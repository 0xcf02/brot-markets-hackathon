/**
 * Purpose: every change the Bot-Discord tab can ask of the bot, as data (ADMIN-API.md): its method, the bot's path, the
 *          body's schema and the answer's. A path parameter that names nothing (a text key off the five, an id that is
 *          not a plain positive number) leaves the path null, and the route answers 404 before calling the bot.
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
import { z } from "zod";

import {
  AwardBodySchema,
  InviteBodySchema,
  LockdownBodySchema,
  MeetingIdSchema,
  RenameBodySchema,
  SettingsPatchSchema,
  TextBodySchema,
  TextKeySchema,
} from "./bodies";
import type { WriteSpec } from "./handlers";
import {
  InviteCreatedSchema,
  LockdownSchema,
  MeetingSavedSchema,
  PointsAwardedSchema,
  SettingsReadSchema,
  TextSavedSchema,
} from "./schemas";

const textPath = (key: string) => {
  const parsed = TextKeySchema.safeParse(key);
  return parsed.success ? (`/texts/${parsed.data}` as const) : null;
};

const meetingPath = (id: string, tail = "") => {
  const parsed = MeetingIdSchema.safeParse(id);
  return parsed.success ? (`/meetings/${parsed.data}${tail}` as const) : null;
};

type Spec = WriteSpec<unknown>;

export const WRITES = {
  lockdown: { method: "POST", path: "/lockdown", body: LockdownBodySchema, answer: LockdownSchema } as Spec,
  settings: { method: "PUT", path: "/settings", body: SettingsPatchSchema, answer: SettingsReadSchema } as Spec,
  invite: {
    ...{ method: "POST", path: "/invites", body: InviteBodySchema, answer: InviteCreatedSchema },
    creates: true,
  } as Spec,
  award: { method: "POST", path: "/points", body: AwardBodySchema, answer: PointsAwardedSchema, creates: true } as Spec,
  text: (key: string): Spec => ({ method: "PUT", path: textPath(key), body: TextBodySchema, answer: TextSavedSchema }),
  rename: (id: string): Spec => ({
    ...{ method: "PUT", path: meetingPath(id), body: RenameBodySchema, answer: MeetingSavedSchema },
  }),
  retry: (id: string): Spec => ({
    ...{ method: "POST", path: meetingPath(id, "/retry"), body: null, answer: MeetingSavedSchema },
  }),
  remove: (id: string): Spec => ({ method: "DELETE", path: meetingPath(id), body: null, answer: z.undefined() }),
};
