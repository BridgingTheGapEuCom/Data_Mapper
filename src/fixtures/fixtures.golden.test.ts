import { describe, expect, it } from 'vitest'
import { customerOnboarding } from './customerOnboarding'
import { orchestratedFanout } from './orchestratedFanout'

/**
 * Golden files: the fixtures as they would sit on disk, committed under
 * `__golden__/`.
 *
 * Every lineage and topology test leans on these two documents, so an
 * accidental edit to one shows up here as a reviewable diff rather than as a
 * confusing failure somewhere downstream. When the S3 serializer lands, its
 * round-trip tests target these same files.
 *
 * Intentional fixture change? `npm test -- -u` rewrites them; review the diff.
 */
describe('fixture golden files', () => {
  it.each([
    ['customerOnboarding', customerOnboarding],
    ['orchestratedFanout', orchestratedFanout],
  ])('%s matches its golden file', async (name, doc) => {
    await expect(JSON.stringify(doc, null, 2) + '\n').toMatchFileSnapshot(`./__golden__/${name}.json`)
  })
})
