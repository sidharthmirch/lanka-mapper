import type { ReactNode } from 'react'
import OpenInNewIcon from '@mui/icons-material/OpenInNew'

export default function ExternalLink({ href, children, className = '' }: { href: string; children: ReactNode; className?: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={`font-semibold text-link underline hover:decoration-2 ${className}`}>
      {children}
      <OpenInNewIcon sx={{ fontSize: 14, ml: '2px', verticalAlign: '-2px' }} aria-hidden />
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  )
}
