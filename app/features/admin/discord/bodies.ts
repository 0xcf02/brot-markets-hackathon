/**
 * Purpose: what the panel's write routes accept from the browser before anything reaches the bot (ADMIN-API.md's
 *          bodies and path parameters): a settings patch of known fields only (whole numbers, booleans, the meeting
 *          language and model; the bot checks each against its limits and names the field it refuses), the lockdown's
 *          switch, a tracked link's label and owner, a manual award, a posted text, a meeting's title, and the two path
 *          parameters (a text's key, a meeting's id). Lengths as the contract counts them, after trimming.
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
import { z } from "zod";

import { LANGUAGES, MODELS, TEXT_KEYS } from "./schemas";

const whole = z.number().int();
const text = (min: number, max: number) => z.string().trim().min(min).max(max);
/** A Discord id: a snowflake, digits only. */
export const SnowflakeSchema = z.string().regex(/^\d{17,20}$/, "not a Discord id");

const patch = <T extends z.ZodRawShape>(shape: T) => z.strictObject(shape).partial().optional();

export const SettingsPatchSchema = z
  .strictObject({
    gate: patch({ minAccountDays: whole, raidJoins: whole, raidSeconds: whole, autoLockdown: z.boolean() }),
    tickets: patch({ perHour: whole }),
    points: patch({ bugFixed: whole, securityFixed: whole, ideaAdopted: whole }),
    meet: patch({
      language: z.enum(LANGUAGES),
      model: z.enum(MODELS),
      summary: z.boolean(),
      postToTeam: z.boolean(),
      emailPartners: z.boolean(),
      aloneMinutes: whole,
      maxHours: whole,
      audioDays: whole,
    }),
  })
  .refine((p) => Object.values(p).some((group) => group && Object.keys(group).length > 0), "nothing to change");

export const LockdownBodySchema = z.strictObject({ on: z.boolean() });

export const InviteBodySchema = z.strictObject({ label: text(1, 60), ownerId: SnowflakeSchema.optional() });

export const AwardBodySchema = z.strictObject({
  userId: SnowflakeSchema,
  delta: whole
    .min(-1000)
    .max(1000)
    .refine((n) => n !== 0, "the delta cannot be 0"),
  reason: text(3, 120),
});

export const TextBodySchema = z.strictObject({ title: text(1, 256), body: text(1, 4000) });

export const RenameBodySchema = z.strictObject({ title: text(1, 120) });

export const TextKeySchema = z.enum(TEXT_KEYS);
/** A meeting's id in a path: a positive whole number, written plainly (no sign, no leading zero, no exponent). */
export const MeetingIdSchema = z
  .string()
  .regex(/^[1-9]\d{0,15}$/)
  .transform(Number);

export type SettingsPatch = z.infer<typeof SettingsPatchSchema>;
