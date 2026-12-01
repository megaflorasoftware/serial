/**
 * Zone abbreviations feeds state that `Date` does not read, by UTC offset.
 * Ambiguous ones such as IST are left out: a wrong guess misplaces an item
 * further than its first-seen time does.
 */
const ZONE_OFFSETS: Record<string, string> = {
  WET: "+0000",
  WEST: "+0100",
  BST: "+0100",
  CET: "+0100",
  MET: "+0100",
  CEST: "+0200",
  MEST: "+0200",
  EET: "+0200",
  EEST: "+0300",
  SAST: "+0200",
  MSK: "+0300",
  HKT: "+0800",
  SGT: "+0800",
  AWST: "+0800",
  JST: "+0900",
  KST: "+0900",
  ACST: "+0930",
  ACDT: "+1030",
  AEST: "+1000",
  AEDT: "+1100",
  NZST: "+1200",
  NZDT: "+1300",
  HST: "-1000",
  AKST: "-0900",
  AKDT: "-0800",
  NST: "-0330",
  NDT: "-0230",
};

/**
 * A stated date as something `Date` reads. A date that reads already is kept
 * as stated, so the item's digest does not change.
 */
function readableDate(stated: string | undefined) {
  if (!stated) return undefined;
  if (Number.isFinite(Date.parse(stated))) return stated;
  const zone = /\s([A-Z]{3,4})\s*$/.exec(stated);
  const offset = zone && ZONE_OFFSETS[zone[1]!];
  if (!offset) return undefined;
  const time = Date.parse(`${stated.slice(0, zone.index)} ${offset}`);
  return Number.isFinite(time) ? new Date(time).toISOString() : undefined;
}

/**
 * An item's date from the candidates its feed states, in order of preference:
 * the first that reads. With none readable it is the first stated, or empty.
 */
export function statedItemDate(...candidates: Array<string | undefined>) {
  for (const candidate of candidates) {
    const date = readableDate(candidate);
    if (date) return date;
  }
  return candidates.find(Boolean) ?? "";
}

/**
 * Keep undated items stable across refreshes at the database's second
 * precision. Undated items first seen together keep their feed's order,
 * newest first: each `position` places an item one second earlier.
 */
export function resolveItemDate(
  date: Date,
  existing: Date | undefined,
  firstSeen: Date,
  position: number,
) {
  if (Number.isFinite(date.getTime())) return date;
  if (existing && Number.isFinite(existing.getTime())) return existing;
  return new Date((Math.floor(firstSeen.getTime() / 1000) - position) * 1000);
}
