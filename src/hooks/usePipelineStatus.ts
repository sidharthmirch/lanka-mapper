'use client'

import { useEffect, useState } from 'react'
import type { PipelineStatus } from '@/types'

const PUBLIC_BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? ''

let request: Promise<PipelineStatus | null> | null = null

function isPipelineStatus(value: unknown): value is PipelineStatus {
  return Boolean(value && typeof value === 'object' && Array.isArray((value as PipelineStatus).jobs))
}

/** One shared read of `pipeline-status.json`. Missing or malformed → null, never an error. */
export function loadPipelineStatus(): Promise<PipelineStatus | null> {
  if (!request) {
    request = fetch(`${PUBLIC_BASE_PATH}/data/pipeline-status.json`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: unknown) => (isPipelineStatus(json) ? json : null))
      .catch(() => null)
  }
  return request
}

export function usePipelineStatus(): { status: PipelineStatus | null; loaded: boolean } {
  const [state, setState] = useState<{ status: PipelineStatus | null; loaded: boolean }>({ status: null, loaded: false })
  useEffect(() => {
    let cancelled = false
    void loadPipelineStatus().then((status) => {
      if (!cancelled) setState({ status, loaded: true })
    })
    return () => {
      cancelled = true
    }
  }, [])
  return state
}
