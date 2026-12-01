/**
 * Reviewed per-dataset plot decisions (src/data/plot-decisions.json).
 *
 * Only for what plotLens.ts cannot infer from the numbers: whether a national
 * dataset's sub-series are mutually exclusive parts of one whole when no
 * "total" series is published to check them against. A decision records the
 * series count it was reviewed against and is ignored once that changes
 * (upstream added or dropped sub-series), so a stale review never unlocks a
 * stack. Evidence: docs/design/plot-lenses.md.
 */
import raw from '@/data/plot-decisions.json'
import type { PlotDecision } from './plotLens'

export interface StoredPlotDecision extends PlotDecision {
  /** Number of series when reviewed; the decision lapses when it differs. */
  seriesCount: number
}

interface PlotDecisionsFile {
  version: number
  decisions: Record<string, StoredPlotDecision>
}

const file = raw as unknown as PlotDecisionsFile

export const PLOT_DECISIONS: Readonly<Record<string, StoredPlotDecision>> = Object.freeze({ ...file.decisions })

export function plotDecisionKey(datasetId: string, metric: string): string {
  return `${datasetId}::${metric}`
}

/** The reviewed decision for this dataset × metric, or null when there is none or it is stale. */
export function plotDecisionFor(
  datasetId: string,
  metric: string,
  seriesCount: number,
  decisions: Readonly<Record<string, StoredPlotDecision>> = PLOT_DECISIONS,
): PlotDecision | null {
  const d = decisions[plotDecisionKey(datasetId, metric)]
  if (!d || d.seriesCount !== seriesCount || !d.reason) return null
  return { partsOfWhole: d.partsOfWhole, reason: d.reason }
}
