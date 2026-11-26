/**
 * Prettify upstream dataset names into short, readable display labels and group
 * them into parent categories. The raw upstream name is preserved separately
 * (DatasetManifestEntry.originalName) so it stays recoverable in the UI.
 *
 * Examples:
 *   "Agriculture-rubber (CBSL)"                                  → { display: "Rubber", category: "Agriculture" }
 *   "Analysis OF Revenue Collection OF Provincial Councils Excise Duties"
 *                                                                → { display: "Excise Duties", category: "Provincial Council Revenue" }
 *   "Unemployment Rate by District"                             → { display: "Unemployment Rate by District", category: "Labour & Employment" }
 */

import { normalizePresentationText } from './presentationText'

/** Connector words lowercased mid-title (never at position 0). */
const LOWER_WORDS = new Set([
  'of', 'and', 'by', 'in', 'on', 'for', 'to', 'the', 'a', 'an', 'vs', 'per', 'at', 'with', 'from',
])

/** Redundant trailing source/agency tag — the source is shown separately in the UI. */
const SOURCE_TAG = /\s*\((?:CBSL|DCS|CBS|GOV\.?LK|LDFLK|LDS|NADA|SLBFE|CEB|IRD|HIES|ESS)\)\s*$/i

/** Topic keyword → parent category. First match wins; order = specificity. */
// Patterns use a leading word boundary + stem (no trailing \b) so suffixes match
// (e.g. "unemploy" → "Unemployment"). Short ambiguous words are kept whole (\btea\b).
const TOPIC_RULES: Array<[RegExp, string]> = [
  [/revenue collection of provincial councils/i, 'Provincial Council Revenue'],
  // Before revenue / tax: "Licensed Commercial Banks" and "Electricity Sales - Revenue" are not taxes.
  [/\bbank(?:s|ing)?\b/i, 'Banking & Finance'],
  [/\belectricity\b/i, 'Energy'],
  [/\bwater (?:consumption|supply)\b/i, 'Water Supply'],
  [/\bslbfe\b|\bforeign employment\b/i, 'Labour & Employment'],
  [/\btea\b|\b(agricultur|paddy|rubber|coconut|cultivat|harvest|crop|fisher|livestock|plantation)/i, 'Agriculture'],
  [/\b(revenue|excise|dut(y|ies)|licen[sc]|tariff|customs|\btax)/i, 'Revenue & Taxation'],
  [/\b(population|census|demographic|migrat)/i, 'Population'],
  [/\b(crime|police|offence|arrest|grave)/i, 'Crime & Safety'],
  [/\b(employ|unemploy|labour|labor|workforce|wage|participation)/i, 'Labour & Employment'],
  [/\b(education|school|literac|student|universit|enrol|teacher)/i, 'Education'],
  [/\b(health|hospital|disease|mortal|medical|dengue|patient)/i, 'Health'],
  [/\b(tourism|tourist|accommodation|occupanc|hotel)/i, 'Tourism'],
  [/\b(energy|power|electricity|generation|hydro|solar|wind|grid)/i, 'Energy'],
  [/\b(export|import|trade)/i, 'Trade'],
  [/\b(gdp|gross domestic|econom|expenditure|income|poverty)/i, 'Economy'],
  [/\b(accident|road|transport|vehicle|traffic|railway)/i, 'Transport'],
]

function recase(word: string, index: number): string {
  if (index > 0 && LOWER_WORDS.has(word.toLowerCase())) return word.toLowerCase()
  // Preserve short acronyms (GDP, NCRE, LKR) and tokens that mix digits.
  if (/^[A-Z0-9]{2,5}$/.test(word) || /\d/.test(word)) return word
  // Down-case shouty ALL-CAPS words (REVENUE → Revenue).
  if (/^[A-Z][A-Z]+$/.test(word)) return word[0] + word.slice(1).toLowerCase()
  // Catalog paths frequently arrive as sentence case; make the display label
  // consistently title cased while retaining connector words above.
  if (/^[a-z][a-z]+$/.test(word)) return word[0].toUpperCase() + word.slice(1)
  return word
}

/**
 * ADB Key Indicators headings carry footnote letters glued to the last
 * capitalised word ("BALANCE OF PAYMENTSw", "LABOR FORCEb"). A plural "s"
 * is kept ("ATMs").
 */
const GLUED_FOOTNOTE = /\b([A-Z]{3,})[a-rt-z]\b/g

export function stripGluedFootnotes(raw: string): string {
  return (raw ?? '').replace(GLUED_FOOTNOTE, '$1')
}

/** Normalize whitespace, drop the source tag and glued footnote letters, fix shouty casing. */
export function cleanDatasetName(raw: string): string {
  const stripped = normalizePresentationText(
    stripGluedFootnotes(raw ?? '').replace(/\s+/g, ' ').trim().replace(SOURCE_TAG, '').trim(),
  )
  if (!stripped) return raw ?? ''
  const recased = stripped.split(' ').map(recase).join(' ')
  return recased.charAt(0).toUpperCase() + recased.slice(1)
}

export interface PrettyName {
  /** Short, readable label for display. */
  displayName: string
  /** Parent category for grouping, or undefined if it doesn't fit a known group. */
  category?: string
  /** Unit extracted from an unambiguous trailing title suffix. */
  unit?: string
}

export function prettifyDatasetName(raw: string): PrettyName {
  const sourceName = (raw ?? '').replace(/\s+/g, ' ').trim()
  const embeddedUnit = sourceName.match(/\s+(?:us\$?|usd)\s*(?:million|mn\.?)\s*$/i)
  const name = embeddedUnit
    ? sourceName.slice(0, embeddedUnit.index).trim()
    : sourceName
  if (!name) return { displayName: raw ?? '' }

  // Cluster: "Agriculture-rubber (CBSL)" → Agriculture / "Rubber"
  const agri = name.match(/^agriculture\s*[-:]\s*(.+)$/i)
  if (agri) return {
    displayName: cleanDatasetName(agri[1]),
    category: 'Agriculture',
    ...(embeddedUnit ? { unit: 'US$ Mn' } : {}),
  }

  // Provincial council finance keeps "Provincial Council" in the title: a bare "Expenditures - Total"
  // reads as all public (or household) spending, and a council budget is neither.

  // Cluster: "...Revenue Collection OF Provincial Councils <X>" → Provincial Council Revenue / "Provincial Council Revenue - <X>"
  // (the trailing "(<CBSL category>)" repeats the parent and is dropped).
  const pcr = name.match(/revenue collection of provincial councils[\s\-–]+(.+?)(?:\s+\((?:revenue and expenditure of provincial councils)[^)]*\))?$/i)
  if (pcr) {
    const item = cleanDatasetName(pcr[1]).replace(/^(.+?)\s+Revenue$/i, '$1')
    return {
      displayName: `Provincial Council Revenue - ${item}`,
      category: 'Provincial Council Revenue',
      ...(embeddedUnit ? { unit: 'US$ Mn' } : {}),
    }
  }

  // Cluster: "Revenue and Expenditure of Provincial Councils-Expenditure-<X> (…)" → Provincial Council Finance / "Provincial Council Expenditure - <X>"
  const pcf = name.match(/^revenue and expenditure of provincial councils[\s\-–]+(.+?)(?:\s+\((?:revenue and expenditure of provincial councils)[^)]*\))?$/i)
  if (pcf) return {
    // "Expenditure of Provincial Councils" (the national roll-up) already names the councils once.
    displayName: `Provincial Council ${cleanDatasetName(pcf[1].replace(/\s*-\s*/g, ' - ')).replace(/^Expenditures\b/, 'Expenditure').replace(/\s+of Provincial Councils\b/i, '')}`,
    category: 'Provincial Council Finance',
    ...(embeddedUnit ? { unit: 'US$ Mn' } : {}),
  }

  let category: string | undefined
  for (const [re, cat] of TOPIC_RULES) {
    if (re.test(name)) { category = cat; break }
  }
  return {
    displayName: cleanDatasetName(name),
    category,
    ...(embeddedUnit ? { unit: 'US$ Mn' } : {}),
  }
}
