import fs from 'node:fs'
import path from 'node:path'

const IGNORED_DIRS = new Set(['.git', 'node_modules', 'dist', '.turbo', '.vite-hooks', 'coverage'])

export function walkFiles(dir, root, out = []) {
  if (!fs.existsSync(dir)) return out
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORED_DIRS.has(entry.name)) continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      walkFiles(full, root, out)
    } else if (entry.isFile()) {
      out.push(path.relative(root, full).split(path.sep).join('/'))
    }
  }
  return out
}

export function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'))
}
