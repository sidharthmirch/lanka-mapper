'use client'

import type { ReactNode } from 'react'

export type CatalogUpstreamProvider = 'ldflk' | 'lds' | 'both' | 'gov'

const PROVIDERS = {
  ldflk: { label: 'Lanka Data Foundation', href: 'https://ldflk.github.io/datasets/', name: 'Lanka Data Foundation catalog' },
  lds: { label: 'Lanka Data Search', href: 'https://nuuuwan.github.io/lanka_data_search/', name: 'Lanka Data Search' },
  gov: { label: 'data.gov.lk', href: 'https://data.gov.lk/', name: 'Sri Lanka national open-data portal data.gov.lk' },
} as const

function ProviderLink({ id }: { id: keyof typeof PROVIDERS }) {
  const p = PROVIDERS[id]
  return (
    <a
      href={p.href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`${p.name} (opens in a new tab)`}
      className="text-s font-semibold text-link underline hover:text-ink"
    >
      {p.label}
    </a>
  )
}

/** The catalog(s) an agency's datasets reach Lanka Mapper through. */
export function CatalogProviderPills({ provider }: { provider: CatalogUpstreamProvider }): ReactNode {
  if (provider === 'both') {
    return (
      <span className="inline-flex flex-wrap items-center gap-2">
        <ProviderLink id="ldflk" />
        <ProviderLink id="lds" />
      </span>
    )
  }
  return <ProviderLink id={provider} />
}
