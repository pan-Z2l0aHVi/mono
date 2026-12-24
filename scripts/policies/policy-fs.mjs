import fs from 'node:fs'
import path from 'node:path'

const IGNORED_DIRS = new Set(['.git', 'node_modules', 'dist', '.turbo', '.vite-hooks', 'coverage'])
const IGNORED_REL_PREFIXES = new Set(['skills', '.agents/skills', '.agents/skills-vendored'])

export function walkFiles(dir, root, out = []) {
  if (!fs.existsSync(dir)) return out
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORED_DIRS.has(entry.name)) continue
    const full = path.join(dir, entry.name)
    const rel = path.relative(root, full).split(path.sep).join('/')
    if (entry.isDirectory()) {
      if (IGNORED_REL_PREFIXES.has(rel)) continue
      walkFiles(full, root, out)
    } else if (entry.isFile()) {
      out.push(rel)
    }
  }
  return out
}

export function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'))
}
