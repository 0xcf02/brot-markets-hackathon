/**
 * Purpose: whether a pot surface shows at all, and whether it may read the chain (QUESTION-FORMATS-SPEC 1.0.5 sections 12
 *          and 14; Sprint 50's "everything hidden while off"): the devnet build (the only one with a pot), the config read,
 *          the formats section set, and the pot's format switched on (`formats_enabled`). For a wallet that is not the
 *          house opener every subject's source must also be public (`public_sources`), as the opening checks it. Nothing of a
 *          pot is on the page, and nothing about it is read from the chain, before the config is read, off devnet, while the
 *          format's bit is off or for a public wallet while its source is not public; the guards are pure so a test can drive
 *          them without a page. A list never shows a pot the viewer's own page would hide.
 * Version: 0.1.0
 * Sprint:  50 (lane qw)
 */
import { Format, storedFormats, SubjectSource, type GlobalConfig } from "@brot/sdk/read";

import { SITE_CLUSTER } from "@/lib/config";

/** The pot formats this build offers a page for (F4 and F5; the rest come with later sprints). */
export const POT_FORMATS: readonly Format[] = [Format.MultipleChoice, Format.Ranges];

const bit = (mask: number, i: number) => ((mask >>> i) & 1) === 1;

/** The formats section of a config, or `null` while it is not set (the same read the program makes). */
export const sectionOf = (config: GlobalConfig | null | undefined) => (config ? storedFormats(config) : null);

/** The pot formats whose bit is on in the config; none when the section is unset or off devnet. */
export function potFormatsOn(config: GlobalConfig | null | undefined): Format[] {
  const formats = sectionOf(config);
  if (SITE_CLUSTER !== "devnet" || !formats) return [];
  return POT_FORMATS.filter((f) => bit(formats.formatsEnabled, f));
}

/** Whether any pot surface shows or reads at all: the config read and at least one pot format on. */
export const potSurfaceOpen = (config: GlobalConfig | null | undefined): boolean => potFormatsOn(config).length > 0;

/** Whether `wallet` is the config's house opener (a house opening reads no public bit). */
export const isHouseOpener = (config: GlobalConfig, wallet: string | null | undefined): boolean =>
  wallet !== null && wallet !== undefined && config.roles.houseOpener === wallet;

/**
 * Whether a pot of `format` over subjects of `sources` shows for `wallet`: its format on and, but for the house opener,
 * every source public. A pot the wallet may not open is not hidden from its entrants on the page it is read from: the
 * page asks with `viewer: "entrant"` and needs the format only.
 */
export function potVisible(
  config: GlobalConfig | null | undefined,
  pot: { format: Format; sources: readonly SubjectSource[] },
  wallet: string | null | undefined,
  viewer: "opener" | "entrant" = "entrant",
): boolean {
  if (!config || !potFormatsOn(config).includes(pot.format)) return false;
  if (viewer === "entrant") return true;
  const formats = sectionOf(config);
  return isHouseOpener(config, wallet) || (formats !== null && pot.sources.every((s) => bit(formats.publicSources, s)));
}

/** The sources a pot of F4 or F5 reads in this build: Pyth prices, and the Clock for a slot-time range (question 76). */
export const POT_SOURCES: readonly SubjectSource[] = [SubjectSource.PythPrice, SubjectSource.Clock];

/**
 * Whether the creation box shows: a pot surface is open and the wallet is the house opener or at least one source a pot
 * reads is public. Nothing of the box is on the page, and it reads nothing, otherwise.
 */
export function potBoxOpen(config: GlobalConfig | null | undefined, wallet?: string | null): boolean {
  if (!config || !potSurfaceOpen(config)) return false;
  const formats = sectionOf(config);
  return isHouseOpener(config, wallet) || (formats !== null && POT_SOURCES.some((s) => bit(formats.publicSources, s)));
}

/** A list shows a pot only when its own page would (the entrant's view: the format on). */
export const potListed = (config: GlobalConfig | null | undefined, format: Format): boolean =>
  potVisible(config, { format, sources: [] }, null, "entrant");
