import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const demoDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const upstreamLocalesDir = path.resolve(demoDir, '../interweave/frontend/src/locales')
const targetLocalesDir = path.resolve(demoDir, '.wuchale-locales')

mkdirSync(targetLocalesDir, { recursive: true })

for (const poFile of ['en.po', 'zh-CN.po']) {
  const raw = readFileSync(path.join(upstreamLocalesDir, poFile), 'utf8')
  const rewritten = raw
    .split('\n')
    .map(line => (line.startsWith('#: ') ? line.replace(/(^|\s)src\//g, '$1../interweave/frontend/src/') : line))
    .join('\n')
  writeFileSync(path.join(targetLocalesDir, poFile), rewritten, 'utf8')
}

copyFileSync(path.join(upstreamLocalesDir, 'ts.loader.js'), path.join(targetLocalesDir, 'ts.loader.js'))
