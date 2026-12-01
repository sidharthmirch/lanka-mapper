'use client'

import { useEffect, useMemo, useState } from 'react'
import OpenInNewIcon from '@mui/icons-material/OpenInNew'
import { yearSpan } from '@/lib/timelineLabels'

const NADA_BASE = 'https://nada.statistics.gov.lk/index.php'
const NADA_API = `${NADA_BASE}/api/catalog/search?ps=500`
const NADA_PORTAL = `${NADA_BASE}/home`
const PUBLIC_BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? ''

interface NadaStudy {
  id: string
  idno: string
  title: string
  authoring_entity: string | null
  year_start: string | null
  year_end: string | null
  url?: string
  total_downloads?: number
}

function studyUrl(s: NadaStudy): string {
  return s.url && /^https?:/.test(s.url) ? s.url : `${NADA_BASE}/catalog/${s.id}`
}

/** The archive writes the department several ways; the app writes it one way. */
function producerName(raw: string): string {
  return /^(the )?department of census (and|&) statistics\b/i.test(raw.trim()) ? 'Dept. of Census & Statistics' : raw
}

function studyYears(s: NadaStudy): string {
  const a = s.year_start
  const b = s.year_end
  if (a && b) return yearSpan(a, b)
  return a || b || ''
}

/**
 * Department of Census & Statistics National Data Archive (NADA). These are
 * survey and census studies (DDI microdata and reports), not district or year
 * series the map can draw, so each links to its NADA study page. DCS also
 * hosts surveys from Customs, Labour, Police, the Registrar General and others.
 */
export default function NadaArchive() {
  const [studies, setStudies] = useState<NadaStudy[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [query, setQuery] = useState('')

  useEffect(() => {
    let cancelled = false
    const setRows = (rows: NadaStudy[]) => {
      if (!cancelled) setStudies(rows)
    }
    // The snapshot we serve first; the live NADA API (CORS-open) if it is missing.
    void fetch(`${PUBLIC_BASE_PATH}/data/nada-catalog.json`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('no baked'))))
      .then((d) => setRows(d?.studies ?? []))
      .catch(() =>
        fetch(NADA_API, { headers: { Accept: 'application/json' } })
          .then((r) => (r.ok ? r.json() : Promise.reject(new Error('nada'))))
          .then((j) => setRows(j?.result?.rows ?? j?.rows ?? []))
          .catch(() => {
            if (!cancelled) setFailed(true)
          }),
      )
    return () => {
      cancelled = true
    }
  }, [])

  const sorted = useMemo(
    () => (studies ? [...studies].sort((a, b) => Number(b.year_end ?? 0) - Number(a.year_end ?? 0)) : []),
    [studies],
  )
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return sorted
    return sorted.filter((s) => `${s.title} ${s.authoring_entity ?? ''} ${s.idno}`.toLowerCase().includes(q))
  }, [sorted, query])

  const portalLink = (label: string) => (
    <a href={NADA_PORTAL} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 font-semibold text-link underline hover:decoration-2">
      {label}
      <OpenInNewIcon sx={{ fontSize: 14 }} aria-hidden />
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  )

  const header = (
    <div className="flex items-baseline justify-between gap-3">
      <h3 className="font-semi text-l font-bold text-ink">Studies in the National Data Archive</h3>
      <span className="text-s">{portalLink('Open the archive')}</span>
    </div>
  )

  if (failed) {
    return (
      <section className="mt-8">
        {header}
        <p className="mt-2 rounded border border-rule bg-surface p-3 text-s text-ink-2">
          The Department of Census &amp; Statistics archive could not be reached. Browse it directly on{' '}
          {portalLink('nada.statistics.gov.lk')}.
        </p>
      </section>
    )
  }

  return (
    <section className="mt-8">
      {header}
      <p className="mt-1 max-w-[70ch] text-s text-ink-2">
        Survey and census studies kept by the Dept. of Census &amp; Statistics for several agencies (Customs, Labour,
        Police, the Registrar General and more). Each study opens on the archive, where its data and documents are.
      </p>

      <div className="mt-2 overflow-hidden rounded border border-rule bg-surface">
        <div className="flex items-center justify-between gap-2 border-b border-rule bg-fill p-2">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by title, agency or ID"
            aria-label="Filter NADA studies"
            className="min-w-0 flex-1 rounded border border-rule-strong bg-surface px-2.5 py-1.5 text-m text-ink placeholder:text-ink-3 hover:border-ink focus-visible:border-focus focus-visible:outline-offset-0"
          />
          <span className="num shrink-0 px-1 text-s text-ink-3">
            {studies == null ? '' : `${filtered.length} of ${studies.length}`}
          </span>
        </div>

        {studies == null ? (
          <p role="status" className="px-3 py-6 text-center text-s text-ink-3">Loading the archive…</p>
        ) : filtered.length === 0 ? (
          <p className="px-3 py-6 text-center text-s text-ink-3">No studies match “{query}”. Clear the filter to see all {studies.length}.</p>
        ) : (
          <ul className="max-h-[360px] divide-y divide-rule overflow-y-auto overscroll-contain">
            {filtered.map((s) => (
              <li key={s.id}>
                <a
                  href={studyUrl(s)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group flex items-start gap-2 px-3 py-1.5 text-ink no-underline hover:bg-fill active:bg-rule"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-s font-semibold group-hover:text-link group-hover:underline" title={s.title}>
                      {s.title}
                    </span>
                    {s.authoring_entity && (
                      <span className="block truncate text-s text-ink-3">{producerName(s.authoring_entity)}</span>
                    )}
                  </span>
                  {studyYears(s) && (
                    <span className="num shrink-0 text-s text-ink-2">{studyYears(s)}</span>
                  )}
                  <OpenInNewIcon sx={{ fontSize: 14, mt: '2px', flexShrink: 0 }} className="text-ink-3 group-hover:text-link" aria-hidden />
                  <span className="sr-only"> (opens in a new tab)</span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}
