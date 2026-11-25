'use client'

import { Component, ReactNode } from 'react'
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutline'

interface Props {
  children: ReactNode
  fallback?: ReactNode
}

interface State {
  hasError: boolean
  error: Error | null
}

export default class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props)
    this.state = { hasError: false, error: null }
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error }
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('ErrorBoundary caught:', error, errorInfo)
  }

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback
      }

      return (
        <div role="alert" className="flex h-screen w-screen items-center justify-center bg-ground p-4">
          <div className="w-full max-w-md rounded border border-rule bg-surface p-5">
            <h2 className="flex items-center gap-2 font-semi text-l font-bold text-ink">
              <ErrorOutlineIcon sx={{ fontSize: 20, color: 'var(--warn)' }} />
              This view stopped working
            </h2>
            <p className="mt-2 text-m text-ink-2">
              {this.state.error?.message || 'An unexpected error occurred.'} Try again to reload the view; your dataset, year and selection are kept.
            </p>
            <button
              type="button"
              // Clearing the boundary re-mounts the children and keeps store state; a page reload would lose playback and sidebar state.
              onClick={() => this.setState({ hasError: false, error: null })}
              className="mt-4 min-h-[32px] rounded border border-rule-strong bg-surface px-3 text-m font-semibold text-ink hover:border-ink hover:bg-fill active:bg-rule"
            >
              Try again
            </button>
          </div>
        </div>
      )
    }

    return this.props.children
  }
}
