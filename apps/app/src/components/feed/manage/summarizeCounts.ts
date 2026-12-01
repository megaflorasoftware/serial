/** Joins the non-zero counts of a row's attachments: "2 tags · 1 view". */
export function summarizeCounts(
  counts: Array<[count: number, singular: string]>,
) {
  return counts
    .filter(([count]) => count > 0)
    .map(([count, singular]) => `${count} ${singular}${count === 1 ? "" : "s"}`)
    .join(" · ");
}
