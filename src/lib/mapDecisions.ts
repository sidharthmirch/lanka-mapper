/**
 * Reviewed per-dataset map decisions (src/data/map-decisions.json).
 *
 * Written by the dataset review (`npm run review:datasets`, rubric in
 * docs/cartography/map-decisions.md). `resolveMapDecision` applies a decision
 * only while its signature matches the dataset; otherwise the rule table in
 * normalize.ts decides.
 */
import raw from '@/data/map-decisions.json'
import type { MapDecision, MapDecisions } from './normalize'

interface MapDecisionsFile {
  version: number
  decisions: Record<string, MapDecision>
}

const file = raw as unknown as MapDecisionsFile

export const MAP_DECISIONS_VERSION: number = file.version

export const MAP_DECISIONS: MapDecisions = Object.freeze({ ...file.decisions })
