import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterAll, it } from 'vite-plus/test'

import { defineContextCorpus, type ContextCorpusOptions } from '../context-corpus'

const tempRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'greypan-context-corpus-')))
let fixture = 0

function write(root: string, file: string, content: string): void {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
  fs.writeFileSync(path.join(root, file), content)
}

// 只开必要分支：workspace、ADR、软链、架构索引与 commit scope 各有专门的门禁，这里验证的是
// options 真的驱动语料面与授权判定，而不是这一份 fixture 恰好合法。
const options: ContextCorpusOptions = {
  entry: 'AGENTS.md',
  entryMarkers: ['docs/agents/workflow.md'],
  rootDocuments: ['AGENTS.md'],
  forbiddenRootFiles: [],
  agentDocs: 'docs/agents',
  adrDocs: 'docs/adr',
  agentAssets: '.agents',
  rules: '.agents/rules',
  skills: {
    lockFile: 'skills-lock.json',
    entity: 'skills',
    surface: '.agents/skills',
    vendored: '.agents/skills-vendored',
    facades: []
  },
  workspaces: [],
  applicationDirs: [],
  referenceDirs: [],
  requiredScripts: [],
  symlinks: [],
  authorization: { pointer: 'workflow.md#custom', owner: 'docs/agents/workflow.md' }
}

const contextCorpus = defineContextCorpus(options)

function makeFixture(routed = true): string {
  const root = path.join(tempRoot, `fixture-${fixture++}`)
  write(root, 'pnpm-workspace.yaml', 'packages:\n  - packages/*\n')
  write(root, 'package.json', `${JSON.stringify({ scripts: {} }, null, 2)}\n`)
  write(root, 'skills-lock.json', `${JSON.stringify({ skills: {} }, null, 2)}\n`)
  write(
    root,
    'AGENTS.md',
    routed
      ? '# 入口\n\n[workflow](docs/agents/workflow.md)\n\n[a](docs/agents/a.md)\n'
      : '# 入口\n\n[workflow](docs/agents/workflow.md)\n'
  )
  write(root, 'docs/agents/workflow.md', '# workflow\n\n## custom\n')
  write(root, 'docs/agents/a.md', '# a\n\n这里没有远端写命令。\n')
  return root
}

// 链里会 spawn git（跟踪 Markdown 清单），env 显式给出一份不依赖开发者 shell 的副本。
type Corpus = ReturnType<typeof defineContextCorpus>

function run(plugin: Corpus, root: string) {
  return plugin.make({ root, env: { ...process.env } }).run()
}

async function failure(plugin: Corpus, root: string): Promise<string> {
  const result = await run(plugin, root)
  if (result.ok) assert.fail('expected context-corpus to fail')
  return result.error
}

it('context-corpus', async () => {
  assert.ok((await run(contextCorpus, makeFixture())).ok)

  // 链接面承重：死链与失效节锚点必须各自判红，否则把这段扫描整块删掉也不会有用例变红。
  // 路由与授权判定各自独立报错，不会替它红。
  const deadLinks = makeFixture()
  write(
    deadLinks,
    'AGENTS.md',
    '# 入口\n\n[workflow](docs/agents/workflow.md)\n\n[a](docs/agents/gone.md)\n\n[节](docs/agents/a.md#missing)\n'
  )
  const dead = await failure(contextCorpus, deadLinks)
  assert.match(dead, /^md:[\s\S]*AGENTS\.md: broken local link docs\/agents\/gone\.md/)
  assert.match(dead, /AGENTS\.md: broken local anchor docs\/agents\/a\.md#missing/)

  // 路由表由入口提供：入口没提到的 task-specific 文档没有加载路径。
  assert.match(
    await failure(contextCorpus, makeFixture(false)),
    /^md:[\s\S]*docs\/agents\/a\.md: no loading path from the AGENTS\.md task routing table/
  )

  // 授权指针来自组合点：同一篇文档，换一个 pointer 就从通过变成失败。
  const unauthorized = makeFixture()
  write(unauthorized, 'docs/agents/a.md', '# a\n\n执行 git push 后合并。\n')
  assert.match(
    await failure(contextCorpus, unauthorized),
    /^md:[\s\S]*a\.md: remote write commands require the authorization pointer workflow\.md#custom/
  )

  // pointer 命中即通过；文档名写成链接，因为裸文本引用本身已被语料门禁判红。
  write(unauthorized, 'docs/agents/a.md', '# a\n\n执行 git push 前先读 [workflow.md](./workflow.md#custom)。\n')
  assert.ok((await run(contextCorpus, unauthorized)).ok)

  const otherPointer = defineContextCorpus({
    ...options,
    authorization: { pointer: 'workflow.md#other', owner: 'docs/agents/workflow.md' }
  })
  assert.match(
    await failure(otherPointer, unauthorized),
    /^md:[\s\S]*a\.md: remote write commands require the authorization pointer workflow\.md#other/
  )

  // owner 文档定义授权机制本身，不要求指向自己。
  const owned = makeFixture()
  write(owned, 'docs/agents/workflow.md', '# workflow\n\n## custom\n\n执行 git push。\n')
  assert.ok((await run(contextCorpus, owned)).ok)
})

it('literal workspaces are covered as workspace roots themselves', async () => {
  const literal = defineContextCorpus({ ...options, workspaces: ['tools/cli'] })
  const missing = makeFixture()
  write(missing, 'tools/cli/package.json', '{}\n')
  write(missing, 'tools/cli/README.md', '# cli\n')
  // 字面量包自身没有入口文档、祖先（tools/）也没有：必须报路由缺口，而不是只查它的子目录。
  assert.match(await failure(literal, missing), /tools\/cli: workspace needs its own AGENTS\.md/)

  const covered = makeFixture()
  write(covered, 'tools/cli/package.json', '{}\n')
  write(covered, 'tools/cli/AGENTS.md', '# cli\n')
  assert.ok((await run(literal, covered)).ok)

  // 目录自身的 README 进指令面语料：易漂移短语必须被扫到。
  const readme = makeFixture()
  write(readme, 'tools/cli/package.json', '{}\n')
  write(readme, 'tools/cli/AGENTS.md', '# cli\n')
  write(readme, 'tools/cli/README.md', '# cli\n\n自动更新尚未实现。\n')
  assert.match(await failure(literal, readme), /tools\/cli\/README\.md: volatile snapshot phrase/)

  // 容器目录（自身没有 package.json）的根级 README 不进指令面：那是容器，不是 workspace 包。
  const container = defineContextCorpus({ ...options, workspaces: ['packages'] })
  const containerRoot = makeFixture()
  write(containerRoot, 'packages/README.md', '# packages\n\n自动更新尚未实现。\n')
  assert.ok((await run(container, containerRoot)).ok)

  // 字面量包内部的子目录 README 同样不进指令面：包内任意目录不是 workspace。
  const nested = makeFixture()
  write(nested, 'tools/cli/package.json', '{}\n')
  write(nested, 'tools/cli/AGENTS.md', '# cli\n')
  write(nested, 'tools/cli/README.md', '# cli\n')
  write(nested, 'tools/cli/internal/README.md', '# internal\n\n自动更新尚未实现。\n')
  assert.ok((await run(literal, nested)).ok)
})

it('commit scopes collapse nested workspaces', async () => {
  const scoped = (file: string) =>
    defineContextCorpus({
      ...options,
      commitScopes: {
        file,
        rootScope: 'root',
        pick: config => (config as { prompt?: { scopes?: readonly string[] } }).prompt?.scopes ?? []
      }
    })
  const makeNestedFixture = (): string => {
    const root = makeFixture()
    write(root, 'pnpm-workspace.yaml', 'packages:\n  - packages/**\n')
    write(root, 'packages/app/package.json', `${JSON.stringify({ name: '@acme/app', private: true })}\n`)
    write(root, 'packages/app/web/package.json', `${JSON.stringify({ name: '@acme/app-web', private: true })}\n`)
    return root
  }

  // 嵌套 workspace 归入最近的祖先 workspace，不要求在 scope 清单里单独出现。
  const passing = makeNestedFixture()
  write(passing, 'commitlint.config.js', "export default { prompt: { scopes: ['root', 'app'] } }\n")
  assert.ok((await run(scoped('commitlint.config.js'), passing)).ok)

  // 反过来，把嵌套 workspace 当独立 scope 登记就是指向不存在的 option。
  const failing = makeNestedFixture()
  write(failing, 'commitlint-extra.config.js', "export default { prompt: { scopes: ['root', 'app', 'app-web'] } }\n")
  assert.match(
    await failure(scoped('commitlint-extra.config.js'), failing),
    /^md:[\s\S]*lists an unknown scope: app-web/
  )
})

it('allows workspaces without entry files when requireWorkspaceEntry is false while still checking existing ones', async () => {
  const makeWorkspaceFixture = (withBrokenExistingEntry = false): string => {
    const root = makeFixture()
    write(root, 'packages/bare/package.json', `${JSON.stringify({ name: '@acme/bare', private: true })}\n`)
    if (withBrokenExistingEntry) {
      write(
        root,
        'packages/documented/package.json',
        `${JSON.stringify({ name: '@acme/documented', private: true })}\n`
      )
      write(root, 'packages/documented/AGENTS.md', '# documented\n\n[broken](./missing.md)\n')
    }
    return root
  }

  const defaultRequired = defineContextCorpus({ ...options, workspaces: ['packages'] })
  assert.match(
    await failure(defaultRequired, makeWorkspaceFixture()),
    /^md:[\s\S]*packages\/bare: workspace needs its own AGENTS\.md, or an ancestor directory that has one/
  )

  const optionalEntry = defineContextCorpus({
    ...options,
    workspaces: ['packages'],
    requireWorkspaceEntry: false
  })
  assert.ok((await run(optionalEntry, makeWorkspaceFixture())).ok)

  assert.match(
    await failure(optionalEntry, makeWorkspaceFixture(true)),
    /^md:[\s\S]*packages\/documented\/AGENTS\.md: broken local link \.\/missing\.md/
  )
})

it('checks direct container workspaces named dist while skipping nested dist artifacts when requireWorkspaceEntry is enabled', async () => {
  const root = makeFixture()
  write(root, 'apps/dist/package.json', `${JSON.stringify({ name: '@acme/dist-app', private: true })}\n`)
  write(root, 'apps/app-a/dist/package.json', `${JSON.stringify({ name: '@acme/nested-dist', private: true })}\n`)
  write(
    root,
    'apps/app-a/coverage/package.json',
    `${JSON.stringify({ name: '@acme/nested-coverage', private: true })}\n`
  )

  const withApps = defineContextCorpus({ ...options, workspaces: ['apps'] })
  const error = await failure(withApps, root)
  assert.match(error, /^md: failed with 1 error\(s\):\n- apps\/dist: workspace needs its own AGENTS\.md/)
})

it('rejects unlinked agent doc references in bare text and filename-only inline code while allowing links and code commands', async () => {
  const withAgentContent = (content: string): string => {
    const root = makeFixture()
    write(root, 'docs/agents/a.md', `# a\n\n${content}\n`)
    return root
  }

  assert.match(
    await failure(contextCorpus, withAgentContent('参见 workflow.md')),
    /^md:[\s\S]*docs\/agents\/a\.md: reference to workflow\.md must be a Markdown link/
  )
  assert.match(
    await failure(contextCorpus, withAgentContent('参见 `workflow.md`')),
    /^md:[\s\S]*docs\/agents\/a\.md: reference to workflow\.md must be a Markdown link/
  )
  assert.ok((await run(contextCorpus, withAgentContent('参见 [workflow.md](./workflow.md)'))).ok)
  assert.ok((await run(contextCorpus, withAgentContent('`cat workflow.md`\n```sh\ncat workflow.md\n```'))).ok)
})

it('requires both corpus-status marker and non-authoritative banner for referenceDirs documents', async () => {
  const withReferences = defineContextCorpus({ ...options, referenceDirs: ['docs/research'] })
  const makeRefFixture = (content: string): string => {
    const root = makeFixture()
    write(root, 'docs/research/note.md', content)
    return root
  }

  assert.match(
    await failure(withReferences, makeRefFixture('# 调研\n\n> 状态：非权威参考\n')),
    /^md:[\s\S]*docs\/research\/note\.md: reference corpus requires the corpus-status marker and the non-authoritative banner/
  )
  assert.match(
    await failure(withReferences, makeRefFixture('<!-- corpus-status: reference -->\n# 调研\n')),
    /^md:[\s\S]*docs\/research\/note\.md: reference corpus requires the corpus-status marker and the non-authoritative banner/
  )
  assert.ok(
    (await run(withReferences, makeRefFixture('<!-- corpus-status: reference -->\n# 调研\n\n> 状态：非权威参考\n'))).ok
  )
})

it('requires non-empty paths YAML frontmatter on rule files', async () => {
  const makeRuleFixture = (ruleContent: string): string => {
    const root = makeFixture()
    write(
      root,
      'AGENTS.md',
      '# 入口\n\n[workflow](docs/agents/workflow.md)\n\n[a](docs/agents/a.md)\n\n[rule](.agents/rules/sample.md)\n'
    )
    write(root, '.agents/rules/sample.md', ruleContent)
    return root
  }

  for (const valid of [
    '---\npaths:\n  - "**/*.md"\n---\n\n# rule\n',
    '---\r\npaths:\r\n  - "**/*.md"\r\n---\r\n\r\n# rule\r\n',
    '---\npaths: ["**/*.ts", "**/*.vue"]\n---\n\n# rule\n',
    '---\npaths: "**/*.css"\n---\n\n# rule\n'
  ]) {
    assert.ok((await run(contextCorpus, makeRuleFixture(valid))).ok)
  }

  for (const invalid of [
    '# rule without frontmatter\n',
    '---\npaths:\n  - "**/*.md"\n# unterminated\n',
    '---\nname: sample\n---\n\n# missing paths\n',
    '---\npaths:\n---\n\n# empty multiline paths\n',
    '---\npaths: []\n---\n\n# empty inline array\n',
    '---\npaths: [""]\n---\n\n# blank inline entry\n',
    '---\npaths: ""\n---\n\n# blank scalar\n',
    '---\npaths: null\n---\n\n# yaml null\n',
    '---\npaths: ~\n---\n\n# yaml tilde null\n',
    '---\npaths: ["**/*.md", ""]\n---\n\n# mixed blank inline item\n',
    '---\npaths:\n  - "**/*.md"\n  - ""\n---\n\n# mixed blank multiline item\n',
    '---\n---\n\n# empty frontmatter\n'
  ]) {
    assert.match(await failure(contextCorpus, makeRuleFixture(invalid)), /^md:[\s\S]*\.agents\/rules\/sample\.md:/)
  }
})

afterAll(() => {
  fs.rmSync(tempRoot, { recursive: true, force: true })
})
