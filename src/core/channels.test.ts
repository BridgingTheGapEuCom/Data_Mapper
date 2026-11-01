import { describe, expect, it } from 'vitest'
import { CHANNELS, channelsFor } from './types'

/**
 * The spreadsheet nests the error case inside the response:
 *   RESPONSE → POSITIVE CASE → headers/payload
 *            → ERROR CASE    → headers/payload
 * Error is not a third direction next to request and response.
 */
describe('channel hierarchy', () => {
  it('offers no error channels under request', () => {
    const ids = channelsFor('request', 'error').map((c) => c.id)

    expect(ids).toEqual(['request.payload', 'request.headers', 'request.uriParams', 'request.queryParams'])
  })

  it('keeps the request channels stable whichever response case is active', () => {
    expect(channelsFor('request', 'positive')).toEqual(channelsFor('request', 'error'))
  })

  it('splits the response into a positive case and an error case', () => {
    expect(channelsFor('response', 'positive').map((c) => c.id)).toEqual([
      'response.payload',
      'response.headers',
    ])
    expect(channelsFor('response', 'error').map((c) => c.id)).toEqual([
      'response.error.payload',
      'response.error.headers',
    ])
  })

  it('gives every error channel a response direction, never its own', () => {
    const errorChannels = CHANNELS.filter((c) => c.id.startsWith('response.error.'))

    expect(errorChannels).toHaveLength(2)
    for (const channel of errorChannels) {
      expect(channel.direction).toBe('response')
      expect(channel.responseCase).toBe('error')
    }
  })

  it('assigns a response case to every response channel and none to requests', () => {
    for (const channel of CHANNELS) {
      if (channel.direction === 'response') expect(channel.responseCase).toBeDefined()
      else expect(channel.responseCase).toBeUndefined()
    }
  })
})
