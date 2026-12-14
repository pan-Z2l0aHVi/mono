import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vite-plus/test'

import {
  collectHazardousBoolAttrs,
  defineVueWebComponentBoolProps,
  extractVueTopLevelTemplate,
  findUnsafeVueBoolBindings
} from '../vue-web-component-bool-props'

const tempDirs: string[] = []

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vue-wc-bool-props-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

describe('collectHazardousBoolAttrs', () => {
  it('解析多行与嵌套对象选项，跳过 attribute: false，保留多词与原生重名属性', () => {
    const dir = makeTempDir()
    fs.writeFileSync(
      path.join(dir, 'sample.ts'),
      `
      export class Demo {
        @property({
          type: Boolean,
          converter: { fromAttribute: (v) => v !== null }
        })
        noEscapeClose = false

        @property({ type: Boolean, attribute: 'drag-handle-only' })
        dragHandle = false

        @property({ type: Boolean, attribute: false })
        internalOnly = false

        @property({ type: Boolean, reflect: true })
        override draggable = false

        @property({ type: Boolean })
        open = false
      }
      `
    )

    const attrs = collectHazardousBoolAttrs(dir, new Set(['draggable', 'spellcheck']))
    expect([...attrs].sort()).toEqual(['drag-handle-only', 'draggable', 'no-escape-close'])
  })
})

describe('extractVueTopLevelTemplate', () => {
  it('正确处理内部嵌套 <template v-if>，不提前截断', () => {
    const sfc = `<script setup lang="ts">
const x = '<web-ui-dialog :no-escape-close="false" />'
</script>
<template>
  <div>
    <template v-if="ok">
      <span>ok</span>
    </template>
    <web-ui-dialog :no-escape-close="busy" />
  </div>
</template>`
    const extracted = extractVueTopLevelTemplate(sfc)
    expect(extracted).not.toBeNull()
    expect(extracted!.content).toContain('<web-ui-dialog :no-escape-close="busy" />')
    expect(extracted!.content).not.toContain('false')
  })
})

describe('findUnsafeVueBoolBindings', () => {
  const hazardous = new Set(['no-escape-close', 'draggable', 'spellcheck'])

  it('拦截 :kebab-case、v-bind:、原生重名以及 cond ? false : undefined，处理引号内 > 与注释', () => {
    const template = `
      <!-- <web-ui-dialog :no-escape-close="commented" /> -->
      <web-ui-dialog @click="a > b" :no-escape-close="busy" />
      <web-ui-dialog v-bind:no-escape-close="cond ? false : undefined" />
      <web-ui-drawer :draggable="mobile" />
      <web-ui-input :spellcheck="enabled" />
    `
    const violations = findUnsafeVueBoolBindings(template, 'web-ui-', hazardous)
    expect(violations.map(v => v.attr)).toEqual(['no-escape-close', 'no-escape-close', 'draggable', 'spellcheck'])
  })

  it('放行 .camelCase、:camelCase、.prop、|| undefined、三元真值与常量 true', () => {
    const template = `
      <web-ui-dialog .noEscapeClose="busy" :noEscapeClose="busy" :open="open" />
      <web-ui-dialog :no-escape-close.prop="busy" :no-escape-close="busy || undefined" />
      <web-ui-dialog :no-escape-close="busy ? true : undefined" />
      <web-ui-drawer .draggable="mobile" :draggable="mobile || undefined" :draggable="true" draggable />
    `
    expect(findUnsafeVueBoolBindings(template, 'web-ui-', hazardous)).toEqual([])
  })
})

describe('defineVueWebComponentBoolProps', () => {
  it('空目录或 0 文件时 fail-closed 返回 vue: 错误', async () => {
    const root = makeTempDir()
    const plugin = defineVueWebComponentBoolProps({
      componentsDir: 'packages/ui/components',
      tagPrefix: 'web-ui-',
      nativeCollidingBoolAttrs: ['draggable'],
      vueSearchDirs: ['apps']
    })

    const missingComp = await plugin.make({ root, env: {} }).run()
    expect(missingComp).toMatchObject({ ok: false, error: expect.stringMatching(/^vue: /) })

    fs.mkdirSync(path.join(root, 'packages/ui/components'), { recursive: true })
    fs.writeFileSync(
      path.join(root, 'packages/ui/components/dialog.ts'),
      '@property({ type: Boolean }) noEscapeClose = false\n'
    )
    const missingVueDir = await plugin.make({ root, env: {} }).run()
    expect(missingVueDir.ok).toBe(false)

    fs.mkdirSync(path.join(root, 'apps'), { recursive: true })
    const zeroVueFiles = await plugin.make({ root, env: {} }).run()
    expect(zeroVueFiles.ok).toBe(false)

    fs.writeFileSync(path.join(root, 'apps/App.vue'), '<template><web-ui-dialog .noEscapeClose="busy" /></template>\n')
    const passed = await plugin.make({ root, env: {} }).run()
    expect(passed.ok).toBe(true)
  })

  it('空 tagPrefix 在 run() 内返回 Err 而不抛异常', async () => {
    const root = makeTempDir()
    const plugin = defineVueWebComponentBoolProps({
      componentsDir: 'c',
      tagPrefix: '   ',
      nativeCollidingBoolAttrs: [],
      vueSearchDirs: ['apps']
    })
    const result = await plugin.make({ root, env: {} }).run()
    expect(result).toEqual({ ok: false, error: 'vue: tagPrefix must be non-empty' })
  })
})
