import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { buildFaqShareUrl, copyTextToClipboard, getFaqAnchorId, parseFaqHash } from '../faq-link'

const SAMPLE_ORIGIN = 'https:' + '//example.test'

describe('faq-link utilities', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('generates stable 1-based FAQ anchor ids', () => {
    expect(getFaqAnchorId(0)).toBe('faq-1')
    expect(getFaqAnchorId(9)).toBe('faq-10')
  })

  it('parses valid FAQ hashes within bounds and rejects invalid formats', () => {
    expect(parseFaqHash('#faq-1', 10)).toBe(0)
    expect(parseFaqHash('faq-10', 10)).toBe(9)
    expect(parseFaqHash('#faq-4', 10)).toBe(3)

    expect(parseFaqHash('', 10)).toBeNull()
    expect(parseFaqHash('#', 10)).toBeNull()
    expect(parseFaqHash('#faq', 10)).toBeNull()
    expect(parseFaqHash('#faq-0', 10)).toBeNull()
    expect(parseFaqHash('#faq-01', 10)).toBeNull()
    expect(parseFaqHash('#faq-11', 10)).toBeNull()
    expect(parseFaqHash('#faq-abc', 10)).toBeNull()
    expect(parseFaqHash('#download', 10)).toBeNull()
    expect(parseFaqHash('#faq-1', 0)).toBeNull()
  })

  it('builds share URL preserving path and query while replacing hash', () => {
    expect(buildFaqShareUrl(`${SAMPLE_ORIGIN}/mono/official-website/interweave?lang=en#download`, 'faq-3')).toBe(
      `${SAMPLE_ORIGIN}/mono/official-website/interweave?lang=en#faq-3`
    )
    expect(buildFaqShareUrl(`${SAMPLE_ORIGIN}/interweave`, '#faq-2')).toBe(`${SAMPLE_ORIGIN}/interweave#faq-2`)
  })

  it('rejects cleanly when clipboard API is unavailable and forwards writeText calls when available', async () => {
    vi.stubGlobal('navigator', {})
    await expect(copyTextToClipboard(`${SAMPLE_ORIGIN}/#faq-1`)).rejects.toThrow('Clipboard API is unavailable')

    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    await expect(copyTextToClipboard(`${SAMPLE_ORIGIN}/#faq-1`)).resolves.toBeUndefined()
    expect(writeText).toHaveBeenCalledWith(`${SAMPLE_ORIGIN}/#faq-1`)
  })
})
