import ErrorOutlineIcon from '@mui/icons-material/ErrorOutline'

/**
 * The one mark for a value the data-quality register flags as suspect
 * (src/lib/qualityRegister.ts): a small outlined icon in the warning ink, with
 * the plain-language reason as its accessible name and hover title. Used in
 * the map tooltip, the legend caption and table cells; plots draw the same
 * idea as a ring on the point.
 */
export default function SuspectMark({ text, size = 13, decorative = false }: {
  text: string
  size?: number
  /** The reason is already written next to the mark: hide the icon from assistive tech. */
  decorative?: boolean
}) {
  const a11y = decorative ? { 'aria-hidden': true as const } : { role: 'img', 'aria-label': text, title: text }
  return (
    <span {...a11y} className="inline-flex shrink-0 align-[-2px] text-[var(--amber)]">
      <ErrorOutlineIcon sx={{ fontSize: size }} />
    </span>
  )
}
