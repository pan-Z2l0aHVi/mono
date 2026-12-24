const FAQ_HASH_PATTERN = /^faq-([1-9]\d*)$/

export function getFaqAnchorId(index: number): string {
  return `faq-${index + 1}`
}

export function parseFaqHash(hash: string, count: number): number | null {
  if (!Number.isInteger(count) || count <= 0) return null
  const normalized = hash.startsWith('#') ? hash.slice(1) : hash
  const match = FAQ_HASH_PATTERN.exec(normalized)
  if (!match) return null
  const index = Number(match[1]) - 1
  if (!Number.isSafeInteger(index) || index < 0 || index >= count) return null
  return index
}

export function buildFaqShareUrl(currentHref: string, anchorId: string): string {
  const url = new URL(currentHref)
  url.hash = anchorId.replace(/^#/, '')
  return url.toString()
}

export async function copyTextToClipboard(text: string): Promise<void> {
  if (typeof navigator === 'undefined' || !navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
    throw new Error('Clipboard API is unavailable')
  }
  await navigator.clipboard.writeText(text)
}
