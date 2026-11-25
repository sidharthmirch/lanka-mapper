/**
 * Minimal .xlsx reader on Node built-ins (zip central directory + zlib), so a
 * refresh host needs nothing but `node`. Reads the first worksheet into
 * { cell ref -> string | number }; enough for the plain statistical tables
 * the pipelines fetch (no formulas evaluated, cached values only).
 */
import zlib from 'node:zlib'

const EOCD = 0x06054b50
const CENTRAL = 0x02014b50
const LOCAL = 0x04034b50

/** Map of entry name -> Buffer (deflate or stored entries only). */
export function unzip(buf) {
  let eocd = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i -= 1) {
    if (buf.readUInt32LE(i) === EOCD) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error('xlsx: not a zip file (no end-of-central-directory record)')
  const count = buf.readUInt16LE(eocd + 10)
  let p = buf.readUInt32LE(eocd + 16)
  const out = new Map()
  for (let n = 0; n < count; n += 1) {
    if (buf.readUInt32LE(p) !== CENTRAL) throw new Error('xlsx: corrupt central directory')
    const method = buf.readUInt16LE(p + 10)
    const compressed = buf.readUInt32LE(p + 20)
    const nameLen = buf.readUInt16LE(p + 28)
    const extraLen = buf.readUInt16LE(p + 30)
    const commentLen = buf.readUInt16LE(p + 32)
    const local = buf.readUInt32LE(p + 42)
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen)
    p += 46 + nameLen + extraLen + commentLen
    if (buf.readUInt32LE(local) !== LOCAL) throw new Error(`xlsx: bad local header for ${name}`)
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28)
    const data = buf.subarray(start, start + compressed)
    if (method === 0) out.set(name, Buffer.from(data))
    else if (method === 8) out.set(name, zlib.inflateRawSync(data))
    else throw new Error(`xlsx: unsupported compression ${method} for ${name}`)
  }
  return out
}

const decode = (s) =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')

/** Concatenated text of every <t> in an XML fragment (rich-text runs included). */
const textOf = (xml) => decode([...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join(''))

/**
 * First worksheet (in workbook order) as { cells: { 'B4': 'Province/District', 'C5': 5936, ... }, modified }.
 * `modified` is docProps/core.xml dcterms:modified (ISO) when present.
 */
export function readFirstSheet(buf) {
  const files = unzip(buf)
  const text = (name) => files.get(name)?.toString('utf8')
  const workbook = text('xl/workbook.xml')
  const rels = text('xl/_rels/workbook.xml.rels')
  if (!workbook || !rels) throw new Error('xlsx: workbook.xml or its rels missing')
  const firstId = workbook.match(/<sheet\b[^>]*\br:id="([^"]+)"/)?.[1]
  const rel = [...rels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => m[0]).find((r) => r.includes(`Id="${firstId}"`))
  const target = rel?.match(/Target="([^"]+)"/)?.[1]
  if (!target) throw new Error('xlsx: cannot locate the first worksheet')
  const sheetXml = text(target.startsWith('/') ? target.slice(1) : `xl/${target}`)
  if (!sheetXml) throw new Error(`xlsx: worksheet ${target} missing`)

  const shared = [...(text('xl/sharedStrings.xml') ?? '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textOf(m[1]))
  const cells = {}
  for (const m of sheetXml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const attrs = m[1]
    const body = m[2] ?? ''
    const ref = attrs.match(/\br="([A-Z]+\d+)"/)?.[1]
    if (!ref) continue
    const type = attrs.match(/\bt="([^"]+)"/)?.[1]
    const raw = body.match(/<v>([\s\S]*?)<\/v>/)?.[1]
    let value
    if (type === 's') value = raw === undefined ? undefined : shared[Number(raw)]
    else if (type === 'inlineStr') value = textOf(body)
    else if (type === 'str' || type === 'e') value = raw === undefined ? undefined : decode(raw)
    else if (raw !== undefined) value = Number(raw)
    if (value !== undefined && value !== '') cells[ref] = value
  }
  const modified = text('docProps/core.xml')?.match(/<dcterms:modified[^>]*>([^<]+)</)?.[1] ?? null
  return { cells, modified }
}

/** 'C' -> 3, 'AA' -> 27. */
export const columnIndex = (letters) => [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0)

/** Cells grouped as rows: [{ row, cols: { B: 'Western', C: 5936 } }] in sheet order. */
export function rowsOf(cells) {
  const rows = new Map()
  for (const [ref, value] of Object.entries(cells)) {
    const [, col, row] = ref.match(/^([A-Z]+)(\d+)$/)
    if (!rows.has(Number(row))) rows.set(Number(row), {})
    rows.get(Number(row))[col] = value
  }
  return [...rows.entries()].sort((a, b) => a[0] - b[0]).map(([row, cols]) => ({ row, cols }))
}
