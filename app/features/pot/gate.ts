/**
 * Purpose: whether a pot surface shows at all, and whether it may read the chain (QUESTION-FORMATS-SPEC 1.0.5 sections 12
 *          and 14; Sprint 50's "everything hidden while off", and its fix round): the devnet build (the only one with a pot),
 *          the config read, the formats section set, and the pot's format switched on (`formats_enabled`). For a wallet that
 *          is not the house opener every subject's source must also be public (`public_sources`), as the opening checks it:
 *          a pot on a source that is not public is not on the page for a public wallet, and no list shows it. The creation
 *          box offers only the shapes whose format bit AND source are on (`potShapesOffered`), each by its own bit. A list
 *          item whose format or sources cannot be named is not shown. Nothing of a pot is on the page, and nothing about it
 *          is read from the chain, before the config is read, off devnet, while the format's bit is off or for a public
 *          wallet while its source is not public; the guards are pure so a test can drive them without a page.
 * Version: 0.2.0 (Sprint 50's fix round: the public view for a page and a list, the shapes the box offers, an item that
 *          cannot be named is not listed; 0.1.0)
 * Sprint:  50 (lane qw)
 */
import { Format, storedFormats, SubjectSource, type GlobalConfig } from "@brot/sdk/read";

import { SITE_CLUSTER } from "@/lib/config";

/** The pot formats this build offers a page for (F4 and F5, Sprint 51's race, when, how many and ranking, and Sprint 52's typed guess). */
export const POT_FORMATS: readonly Format[] = [
  Format.MultipleChoice,
  Format.Ranges,
  Format.Race,
  Format.When,
  Format.HowMany,
  Format.Ranking,
  // Sprint 52: the typed guess (F7), hidden while its bit is off like the others.
  Format.Guess,
];

type Cluster = typeof SITE_CLUSTER;

const bit = (mask: number, i: number) => ((mask >>> i) & 1) === 1;

/** The formats section of a config, or `null` while it is not set (the same read the program makes). */
export const sectionOf = (config: GlobalConfig | null | undefined) => (config ? storedFormats(config) : null);

/** The pot formats whose bit is on in the config; none when the section is unset or off devnet. */
export function potFormatsOn(config: GlobalConfig | null | undefined, cluster: Cluster = SITE_CLUSTER): Format[] {
  const formats = sectionOf(config);
  if (cluster !== "devnet" || !formats) return [];
  return POT_FORMATS.filter((f) => bit(formats.formatsEnabled, f));
}

/** Whether any pot surface shows or reads at all: the config read and at least one pot format on. */
export const potSurfaceOpen = (config: GlobalConfig | null | undefined, cluster: Cluster = SITE_CLUSTER): boolean =>
  potFormatsOn(config, cluster).length > 0;

/** Whether `wallet` is the config's house opener (a house opening reads no public bit). */
export const isHouseOpener = (config: GlobalConfig, wallet: string | null | undefined): boolean =>
  wallet !== null && wallet !== undefined && config.roles.houseOpener === wallet;

/** Whether `wallet` may use `source`: the house opener always, anyone else only once the source is public. */
const sourceOpen = (config: GlobalConfig, wallet: string | null | undefined, source: SubjectSource): boolean => {
  const formats = sectionOf(config);
  return isHouseOpener(config, wallet) || (formats !== null && bit(formats.publicSources, source));
};

/**
 * Whether a pot of `format` over subjects of `sources` shows for `wallet`: its format on and, but for the house opener, every
 * source public (the gate's own header and the review rule: a pot on a source that is not public is not on the page for a
 * public wallet). A pot with no source named is not shown.
 */
export function potVisible(
  config: GlobalConfig | null | undefined,
  pot: { format: Format; sources: readonly SubjectSource[] },
  wallet: string | null | undefined,
  cluster: Cluster = SITE_CLUSTER,
): boolean {
  if (!config || !potFormatsOn(config, cluster).includes(pot.format) || pot.sources.length === 0) return false;
  return pot.sources.every((s) => sourceOpen(config, wallet, s));
}

/** The shapes of the creation box, each with the format and the source it needs. */
export type PotShape = "rises" | "falls" | "ranges" | "slot" | "race" | "when" | "count" | "rank";
const NEEDS: Record<PotShape, { format: Format; source: SubjectSource }> = {
  rises: { format: Format.MultipleChoice, source: SubjectSource.PythPrice },
  falls: { format: Format.MultipleChoice, source: SubjectSource.PythPrice },
  ranges: { format: Format.Ranges, source: SubjectSource.PythPrice },
  slot: { format: Format.Ranges, source: SubjectSource.Clock },
  // Sprint 52 (carried from 51): the four formats' boxes, each by its own bit and its own public source (hidden while off).
  race: { format: Format.Race, source: SubjectSource.PythPrice },
  when: { format: Format.When, source: SubjectSource.Clock },
  count: { format: Format.HowMany, source: SubjectSource.PythPrice },
  rank: { format: Format.Ranking, source: SubjectSource.PythPrice },
};

/**
 * The shapes the box offers `wallet`: each only while its format's bit is on and its source is public (the house opener
 * needs no public bit). None while the config is unread, off devnet or every format is off: then the box is not shown.
 */
export function potShapesOffered(
  config: GlobalConfig | null | undefined,
  wallet?: string | null,
  cluster: Cluster = SITE_CLUSTER,
): PotShape[] {
  if (!config) return [];
  const on = potFormatsOn(config, cluster);
  return (Object.keys(NEEDS) as PotShape[]).filter(
    (shape) => on.includes(NEEDS[shape].format) && sourceOpen(config, wallet, NEEDS[shape].source),
  );
}

/** Whether the creation box shows: at least one shape is offered. Nothing of the box is on the page, and it reads nothing, otherwise. */
export const potBoxOpen = (
  config: GlobalConfig | null | undefined,
  wallet?: string | null,
  cluster?: Cluster,
): boolean => potShapesOffered(config, wallet, cluster).length > 0;

const byName = (table: object, name: string): number | null => {
  const value = Object.prototype.hasOwnProperty.call(table, name)
    ? (table as Record<string, unknown>)[name]
    : undefined;
  return typeof value === "number" ? value : null;
};

type ItemNames = { format: string; subjects?: readonly { source: string }[] };

/** What a list item's `names` names of its pot: its format and the sources of its subjects, or `null` where it names none. */
export function itemOf(names: ItemNames | null | undefined): { format: Format; sources: SubjectSource[] } | null {
  if (!names) return null;
  const format = byName(Format, names.format) as Format | null;
  const sources = (names.subjects ?? []).map((s) => byName(SubjectSource, s.source) as SubjectSource | null);
  if (format === null || sources.length === 0 || sources.some((s) => s === null)) return null;
  return { format, sources: sources as SubjectSource[] };
}

/**
 * Whether a list shows an item: only when its own page would show it to `wallet` (its format on, its sources public for a
 * public wallet). An item whose `names` is null or odd is not listed: the list cannot tell what it hides.
 */
export function potItemShown(
  config: GlobalConfig | null | undefined,
  names: ItemNames | null | undefined,
  wallet: string | null | undefined,
  cluster: Cluster = SITE_CLUSTER,
): boolean {
  const item = itemOf(names);
  return item !== null && potVisible(config, item, wallet, cluster);
}
