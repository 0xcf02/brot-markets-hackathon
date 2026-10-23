/**
 * Purpose: the line under the settings forms that says when the bot's settings last changed and who changed them (the
 *          actor the bot recorded: a panel role and short wallet, or "Discord · <name>"); "never" before the first change.
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
import { DISCORD } from "./copy";
import { LocalTime } from "./local-time";

export function SettingsNote({ at, by }: { at: number | null; by: string | null }) {
  return (
    <p className="m-0 text-xs text-dim">
      Settings last changed{" "}
      {at === null ? (
        DISCORD.never
      ) : (
        <>
          <LocalTime ms={at} />
          {by ? ` by ${by}` : ""}
        </>
      )}
      . Changes apply at once, without restarting the bot.
    </p>
  );
}
