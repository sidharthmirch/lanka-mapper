import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { FetchError } from '../lib/http.mjs'
import { findNewestEdition } from '../lib/population.mjs'

const NOW = new Date('2026-12-02T22:51:00.000Z')
const quiet = () => {}

/** Fake fetcher: per-edition outcome is 'file', 'missing' (404) or 'blocked' (403). */
function fakeFetch(outcomes) {
  const asked = []
  const fetchEdition = async (edition) => {
    asked.push(edition)
    const outcome = outcomes[edition] ?? 'missing'
    if (outcome === 'file') return { buffer: Buffer.from(`edition ${edition}`) }
    if (outcome === 'missing') return { notFound: true }
    throw new FetchError(`CBSL ESS ${edition} table 3.21: HTTP 403`, { status: 403 })
  }
  return { fetchEdition, asked }
}

describe('findNewestEdition', () => {
  it('returns the newest edition that exists, probing from next year down', async () => {
    const { fetchEdition, asked } = fakeFetch({ 2026: 'file', 2025: 'file' })
    const found = await findNewestEdition({ now: NOW, knownEdition: 2026, fetchEdition, log: quiet })
    assert.equal(found.edition, 2026)
    assert.deepEqual(asked, [2027, 2026])
  })

  it('moves past a 403 on an edition newer than the one already held', async () => {
    // GitHub runners get 403 (not 404) from cbsl.gov.lk for the unpublished 2027 workbook.
    const { fetchEdition, asked } = fakeFetch({ 2027: 'blocked', 2026: 'file' })
    const found = await findNewestEdition({ now: NOW, knownEdition: 2026, fetchEdition, log: quiet })
    assert.equal(found.edition, 2026)
    assert.deepEqual(asked, [2027, 2026])
  })

  it('fails with the real error when the edition already held is blocked too', async () => {
    const { fetchEdition } = fakeFetch({ 2027: 'blocked', 2026: 'blocked', 2025: 'file' })
    await assert.rejects(
      findNewestEdition({ now: NOW, knownEdition: 2026, fetchEdition, log: quiet }),
      (error) => error instanceof FetchError && /ESS 2026 table 3\.21: HTTP 403/.test(error.message),
    )
  })

  it('fails on the first error when no edition is held yet', async () => {
    const { fetchEdition, asked } = fakeFetch({ 2027: 'blocked', 2026: 'file' })
    await assert.rejects(findNewestEdition({ now: NOW, knownEdition: null, fetchEdition, log: quiet }), /ESS 2027 table 3\.21: HTTP 403/)
    assert.deepEqual(asked, [2027])
  })

  it('does not swallow errors that are not fetch failures', async () => {
    const fetchEdition = async () => {
      throw new TypeError('bug')
    }
    await assert.rejects(findNewestEdition({ now: NOW, knownEdition: 2026, fetchEdition, log: quiet }), TypeError)
  })

  it('reports the skipped error when every edition in the window is missing or blocked', async () => {
    const { fetchEdition } = fakeFetch({ 2027: 'blocked' })
    await assert.rejects(findNewestEdition({ now: NOW, knownEdition: 2026, fetchEdition, log: quiet }), /no edition found for 2024-2027.*ESS 2027 table 3\.21: HTTP 403/)
  })

  it('says no edition was found when all probes are 404', async () => {
    const { fetchEdition, asked } = fakeFetch({})
    await assert.rejects(findNewestEdition({ now: NOW, knownEdition: 2026, fetchEdition, log: quiet }), /^Error: CBSL table 3\.21: no edition found for 2024-2027$/)
    assert.deepEqual(asked, [2027, 2026, 2025, 2024])
  })
})
