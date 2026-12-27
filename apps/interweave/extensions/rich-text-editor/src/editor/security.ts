const MAX_ENTITY_DECODE_ROUNDS = 5

const CUSTOM_ELEMENT_TAG_RE = /^[a-z][a-z0-9._-]*-[a-z0-9._-]*$/

const FORBIDDEN_ATTR_NAMES = new Set([
  '__proto__',
  'constructor',
  'prototype',
  'style',
  'srcdoc',
  'formaction',
  'xlink:href',
  'innerhtml',
  'outerhtml'
])

const ALLOWED_URL_PROTOCOLS = new Set(['http:', 'https:', 'mailto:'])

const NAMED_HTML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  colon: ':',
  tab: '\t',
  newline: '\n',
  nbsp: ' '
}

function decodeHtmlEntitiesOnce(input: string): string {
  return input.replace(/&(?:#x([0-9a-fA-F]+)|#([0-9]+)|([a-zA-Z]+));?/g, (match, hex, dec, named) => {
    if (hex) {
      const code = Number.parseInt(hex, 16)
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match
    }
    if (dec) {
      const code = Number.parseInt(dec, 10)
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match
    }
    if (named) {
      const resolved = NAMED_HTML_ENTITIES[named.toLowerCase()]
      return resolved !== undefined ? resolved : match
    }
    return match
  })
}

/**
 * Iteratively decodes HTML entities up to a fixed point (max 5 rounds) to prevent
 * double-encoded or multi-encoded protocol bypasses (e.g. `&#106;avascript:` or `&amp;#x6a;avascript:`).
 */
export function decodeHtmlEntitiesToFixedPoint(raw: string): string {
  let current = raw
  for (let i = 0; i < MAX_ENTITY_DECODE_ROUNDS; i++) {
    const next = decodeHtmlEntitiesOnce(current)
    if (next === current) break
    current = next
  }
  return current
}

/**
 * Strips ASCII control characters (0x00-0x1F, 0x7F) and whitespace from a URL candidate
 * used for scheme inspection.
 */
function stripControlAndWhitespace(value: string): string {
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\u0000-\u001f\u007f\s]+/g, '')
}

/**
 * Validates and sanitizes a URL against XSS / protocol injection attacks.
 * Returns a safe trimmed URL string, or `null` if rejected.
 */
export function sanitizeUrl(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed) return null

  const decoded = decodeHtmlEntitiesToFixedPoint(trimmed)
  const compact = stripControlAndWhitespace(decoded)
  if (!compact) return null

  // Reject protocol-relative (`//`, `/\`, `\/`, `\\`) and any backslash-prefixed URLs.
  // Browsers treat backslashes as slashes in special schemes, so `\/evil.com` or `/\evil.com`
  // would otherwise bypass protocol-relative checks and resolve as external hosts.
  const normalizedSlashes = compact.replace(/\\/g, '/')
  if (
    compact.startsWith('\\') ||
    trimmed.startsWith('\\') ||
    normalizedSlashes.startsWith('//') ||
    /^[/\\]{2}/.test(trimmed)
  ) {
    return null
  }

  // Inspect everything before the first `/`, `?`, or `#` for a scheme delimiter `:`
  const firstDelimiter = compact.search(/[/?#]/)
  const prefix = firstDelimiter === -1 ? compact : compact.slice(0, firstDelimiter)
  const colonIdx = prefix.indexOf(':')

  if (colonIdx !== -1) {
    const protocol = `${prefix.slice(0, colonIdx).toLowerCase()}:`
    if (!ALLOWED_URL_PROTOCOLS.has(protocol)) {
      return null
    }
    // Validate well-formedness via URL constructor
    try {
      const parsed = new URL(compact)
      if (!ALLOWED_URL_PROTOCOLS.has(parsed.protocol.toLowerCase())) {
        return null
      }
      // Return trimmed original if it has no embedded control characters and decodes cleanly to the same protocol
      // eslint-disable-next-line no-control-regex
      const cleaned = trimmed.replace(/[\u0000-\u001f\u007f]+/g, '')
      return cleaned || null
    } catch {
      return null
    }
  }

  // No scheme: allow fragment anchors (`#...`) and safe relative paths
  // eslint-disable-next-line no-control-regex
  const cleanedRelative = trimmed.replace(/[\u0000-\u001f\u007f]+/g, '')
  if (!cleanedRelative) return null
  if (cleanedRelative.startsWith('#')) return cleanedRelative
  if (cleanedRelative.startsWith('/') && !/^[/\\]{2}/.test(cleanedRelative)) return cleanedRelative
  if (cleanedRelative.startsWith('./') || cleanedRelative.startsWith('../')) return cleanedRelative
  // Plain relative path without scheme (e.g. `docs/guide.md`)
  if (!cleanedRelative.includes(':')) return cleanedRelative

  return null
}

export function isValidUrl(raw: string | null | undefined): boolean {
  return sanitizeUrl(raw) !== null
}

export function escapeHtmlText(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

export function unescapeHtmlText(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
}

export function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

export function unescapeHtmlAttr(value: string): string {
  return unescapeHtmlText(value)
}

export function isValidCustomElementTag(tag: string): boolean {
  return CUSTOM_ELEMENT_TAG_RE.test(tag)
}

export function isForbiddenAttributeName(name: string): boolean {
  const lower = name.toLowerCase().trim()
  if (!lower) return true
  if (lower.startsWith('on')) return true
  return FORBIDDEN_ATTR_NAMES.has(lower)
}

export type WebComponentAttrType = 'string' | 'enum' | 'url'

export interface WebComponentAttributeSchema {
  name: string
  type: WebComponentAttrType
  label?: string
  defaultValue?: string
  options?: readonly string[]
  required?: boolean
}

export interface SanitizeAttributesResult {
  attributes: Record<string, string>
  rejectedAttributes: string[]
}

/**
 * Sanitizes an attribute map against a registered component's schema.
 * Always returns a null-prototype dictionary (`Object.create(null)`) with lowercase keys.
 */
export function sanitizeComponentAttributes(
  rawAttributes: Record<string, unknown> | null | undefined,
  schema: readonly WebComponentAttributeSchema[]
): SanitizeAttributesResult {
  const result: Record<string, string> = Object.create(null)
  const rejectedAttributes: string[] = []
  const schemaByLower = new Map<string, WebComponentAttributeSchema>()

  for (const field of schema) {
    const lower = field.name.toLowerCase()
    if (!isForbiddenAttributeName(lower)) {
      schemaByLower.set(lower, field)
      if (field.defaultValue !== undefined) {
        result[lower] = field.defaultValue
      }
    }
  }

  if (!rawAttributes || typeof rawAttributes !== 'object') {
    return { attributes: result, rejectedAttributes }
  }

  for (const [rawKey, rawVal] of Object.entries(rawAttributes)) {
    const lowerKey = rawKey.toLowerCase().trim()
    if (isForbiddenAttributeName(lowerKey)) {
      rejectedAttributes.push(rawKey)
      continue
    }

    const field = schemaByLower.get(lowerKey)
    if (!field) {
      rejectedAttributes.push(rawKey)
      continue
    }

    const strVal =
      typeof rawVal === 'string'
        ? rawVal
        : typeof rawVal === 'number' || typeof rawVal === 'boolean'
          ? String(rawVal)
          : ''
    if (field.type === 'enum') {
      if (field.options && field.options.includes(strVal)) {
        result[lowerKey] = strVal
      } else {
        if (field.defaultValue !== undefined) {
          result[lowerKey] = field.defaultValue
        }
        rejectedAttributes.push(rawKey)
      }
    } else if (field.type === 'url') {
      const safe = sanitizeUrl(strVal)
      if (safe !== null) {
        result[lowerKey] = safe
      } else {
        delete result[lowerKey]
        rejectedAttributes.push(rawKey)
      }
    } else {
      // 'string'
      // eslint-disable-next-line no-control-regex
      result[lowerKey] = strVal.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    }
  }

  return { attributes: result, rejectedAttributes }
}
