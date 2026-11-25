/** A four-digit year label is under 30px wide at the axis size; keep a clear gap between labels. */
const LABEL_WIDTH_PX = 30
const LABEL_GAP_PX = 14
/** Centre-to-centre spacing between two centred interior labels. */
const INTERIOR_SPACING_PX = LABEL_WIDTH_PX + LABEL_GAP_PX
/**
 * The end labels are anchored to the rail ends (the first starts at 0, the
 * last ends at the rail's width), so an interior label's centre must sit a
 * label and a half plus the gap away from either end.
 */
const END_SPACING_PX = LABEL_WIDTH_PX * 1.5 + LABEL_GAP_PX

/**
 * Which years on an index-spaced timeline get a tick label so that no two
 * labels overlap at this rail width. First and last are labelled whenever both
 * fit; interior labels are added greedily left to right and must clear both
 * ends and the previous label.
 */
export function timelineLabelIndices(count: number, railWidth: number): Set<number> {
  const labelled = new Set<number>()
  if (count <= 0) return labelled
  labelled.add(0)
  if (count === 1) return labelled
  const last = count - 1
  const perIndex = railWidth > 0 ? railWidth / last : 0
  if (perIndex * last < LABEL_WIDTH_PX * 2 + LABEL_GAP_PX) return labelled
  labelled.add(last)
  let previous = 0
  for (let i = 1; i < last; i++) {
    const x = i * perIndex
    const clearOfPrevious = previous === 0 ? x >= END_SPACING_PX : x - previous * perIndex >= INTERIOR_SPACING_PX
    if (clearOfPrevious && (last - i) * perIndex >= END_SPACING_PX) {
      labelled.add(i)
      previous = i
    }
  }
  return labelled
}
