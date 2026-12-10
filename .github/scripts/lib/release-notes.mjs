function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function extractChangelogSection(markdown, version) {
  if (typeof markdown !== 'string' || !version) return null
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  const headingPattern = new RegExp(`^##\\s+${escapeRegExp(version)}\\s*$`)
  const startIndex = lines.findIndex(line => headingPattern.test(line))
  if (startIndex === -1) return null

  const bodyLines = []
  for (let i = startIndex + 1; i < lines.length; i++) {
    if (/^##\s+/.test(lines[i])) break
    bodyLines.push(lines[i])
  }
  const section = bodyLines.join('\n').trim()
  return section.length > 0 ? section : null
}

export function buildReleaseNotes({ repository, version, mergeSha, changelogContent, changelogPath }) {
  const normalizedPath = changelogPath.replace(/\\/g, '/').replace(/^\.\//, '')
  const changelogUrl = `https://github.com/${repository}/blob/${mergeSha}/${normalizedPath}`
  const section = extractChangelogSection(changelogContent, version)
  if (!section) {
    return `See [${normalizedPath}](${changelogUrl}) for release notes.`
  }
  return `${section}\n\nFull changelog: [${normalizedPath}](${changelogUrl})`
}
