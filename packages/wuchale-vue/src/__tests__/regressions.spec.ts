// cspell:words txts Chargé Chargement
// @vitest-environment jsdom
import { expect, it } from 'vite-plus/test'
import { createApp, nextTick } from 'vue'

import { component, transform } from './test-utils'

it('注释节点不干扰静态文本、插值句、装饰元素和富文本提取', async () => {
  const source = `<script setup>const count = 3</script><template>
    <p><!-- note -->Hello world</p>
    <p><!-- prefix -->Total: {{ count }}<!-- suffix --></p>
    <p><!-- note -->Read <strong>this</strong><!-- mid --> now.</p>
    <button><!-- icon --><i class="icon"/> Save</button>
  </template>`
  const result = await transform(source)
  expect(result.bodies).toEqual(['Hello world', 'Total: {0}', 'Read <0>this</0> now.', 'Save'])
  expect(result.warn).not.toHaveBeenCalled()
})

it('无静态文本的空装饰元素与插值共存时，正常提取插值表达式且不误报富文本警告', async () => {
  const source = `<script setup>const active = true</script><template>
    <button title="Status"><span class="dot"/>{{ active ? 'Online' : 'Offline' }}</button>
  </template>`
  const result = await transform(source)
  expect(result.bodies).toEqual(['Status', 'Online', 'Offline'])
  expect(result.warn).not.toHaveBeenCalled()
})

it('无静态文本的非空子元素与插值在富文本拒绝时，静默回退遍历子节点与属性', async () => {
  const source = `<script setup>const ok = true</script><template>
    <div title="Container"><div v-if="ok"><span>Inner text</span></div>{{ ok ? 'Ready' : 'Busy' }}</div>
  </template>`
  const result = await transform(source)
  expect(result.bodies).toEqual(['Container', 'Inner text', 'Ready', 'Busy'])
  expect(result.warn).not.toHaveBeenCalled()
})

it('具名插槽（<template #name> 与 slot="..."）首尾含换行空白时，紧缩覆写不吞插槽也不重复空白', async () => {
  const vueSlotSource = `<script setup>const count = 2</script><template>
    <UiButton>
      <template #icon><Icon :title="'Icon tip'"/></template>
      Read <strong>this</strong> guide
    </UiButton>
    <UiButton>
      <template #icon><Icon :title="'Badge tip'"/></template>
      Total: {{ count }}
    </UiButton>
  </template>`
  const vueResult = await transform(vueSlotSource)
  expect(vueResult.bodies).toEqual(['Icon tip', 'Read <0>this</0> guide', 'Badge tip', 'Total: {0}'])
  expect(vueResult.warn).not.toHaveBeenCalled()
  expect(vueResult.code).toContain('<template #icon>')
  expect(vueResult.code).not.toMatch(/<template #icon>[\s\S]*\n\s*\n\s*<W_w_rich_/)

  const wcSlotSource = `<script setup>const count = 2</script><template>
    <div>
      <span slot="prefix" title="Prefix">Pre</span>
      Read <strong>{{ count }}</strong> items
      <span slot="suffix" title="More">Details</span>
    </div>
  </template>`
  const wcResult = await transform(wcSlotSource)
  expect(wcResult.bodies).toEqual(expect.arrayContaining(['Prefix', 'Pre', 'More', 'Details', 'Read <0>{0}</0> items']))
  expect(wcResult.warn).not.toHaveBeenCalled()
  expect(wcResult.code).toContain('slot="prefix"')
  expect(wcResult.code).toContain('slot="suffix"')
  expect(wcResult.code).not.toMatch(/slot="prefix"[\s\S]*\n\s*\n\s*<W_w_rich_/)
})

it('非 <template> 组件自身携带 v-slot 时不被误剥离，仍按非根结构指令拒绝富文本且不拆译静态文本', async () => {
  const source = `<script setup>const x = 1</script><template>
    <div>Hello <ChildComp v-slot="{ item }">{{ item }}</ChildComp></div>
  </template>`
  const result = await transform(source)
  expect(result.bodies).toEqual([])
  expect(result.code).toBe(source)
  expect(result.warn).toHaveBeenCalledWith(expect.objectContaining({ code: 'unsupported-template' }))
})

it('具名插槽交错夹在默认流静态文本之间时，保留默认流原文并正常翻译插槽与外层属性', async () => {
  const source = `<script setup>const n = 1</script><template>
    <Card title="Outer">Before <template #mid><span>Middle</span></template> After</Card>
  </template>`
  const result = await transform(source)
  expect(result.bodies).toEqual(['Outer', 'Middle'])
  expect(result.warn).toHaveBeenCalledWith(expect.objectContaining({ code: 'unsupported-template' }))
  expect(result.code).not.toContain('_w_runtime_(2)')
})

it('根节点带 v-if / v-else / v-for 时允许富文本提取（复现 SyncFoldersPreAddDialog 场景）', async () => {
  const source = `<script setup>const ready = true; const name = 'Photos'</script><template>
    <div>
      <p v-if="ready">已就绪：<strong>{{ name }}</strong> 可立即导入。</p>
      <p v-else>等待扫描 <strong>{{ name }}</strong> 目录。</p>
    </div>
  </template>`
  const result = await transform(source)
  expect(result.bodies).toEqual(['已就绪：<0>{0}</0> 可立即导入。', '等待扫描 <0>{0}</0> 目录。'])
  expect(result.warn).not.toHaveBeenCalled()
})

it('模板插值与富文本插值支持递归提取内嵌文案，placeholders 保持源码且不双重转义实体', async () => {
  const source = `<script setup>const isAll = true; const count = 5</script><template>
    <div>
      <p>共 {{ isAll ? '全部' : count }} 项</p>
      <p>状态：<strong>{{ isAll ? '已完成' : '进行中' }}</strong></p>
      <p>符号：<strong>{{ "&#125;&#125;" }}</strong></p>
    </div>
  </template>`
  const result = await transform(source)
  expect(result.bodies).toEqual(['共 {0} 项', '全部', '状态：<0>{0}</0>', '已完成', '进行中', '符号：<0>{0}</0>'])
  expect(result.warn).not.toHaveBeenCalled()
  // placeholders 绝不泄漏 _w_runtime_
  for (const txt of result.txts) {
    for (const [, expr] of txt.placeholders) {
      expect(expr).not.toContain('_w_runtime_')
    }
  }
  // 实体编码插值写入 :args 时不能双重转义为 &amp;
  expect(result.code).not.toContain('&amp;#125;')
  // 运行时校验渲染结果
  const app = createApp(
    component(result.compiled, [
      'Total {0} items',
      'All',
      'Status: <0>{0}</0>',
      'Done',
      'Pending',
      'Symbol: <0>{0}</0>'
    ])
  )
  const root = document.createElement('div')
  app.mount(root)
  try {
    const paragraphs = [...root.querySelectorAll('p')].map(el => el.textContent)
    expect(paragraphs).toEqual(['Total All items', 'Status: Done', 'Symbol: }}'])
  } finally {
    app.unmount()
  }
})

it('script.ts 模板字面量嵌套字符串支持递归提取（外层接受与外层拒绝双路径），且保持 ToString 语义', async () => {
  const source = `<script setup lang="ts">
const sample = 1
function label(flag: boolean, raw: unknown) {
  return \`规则：\${flag ? '已启用' : '已停用'} (\${raw})\`
}
</script><template><p>{{ label(true, sample) }}</p></template>`
  const result = await transform(source)
  expect(result.bodies).toEqual(['已启用', '已停用', '规则：{0} ({1})'])
  expect(result.warn).not.toHaveBeenCalled()
  const outer = result.txts.find(t => t.body === '规则：{0} ({1})')!
  expect(outer.placeholders).toEqual([
    ['0', "flag ? '已启用' : '已停用'"],
    ['1', 'raw']
  ])
  // 外层参数仍保留模板字面量 ToString 包装（Symbol 会抛 TypeError）
  expect(result.code).toContain('`${(')

  // 外层被 heuristic 拒绝时，内层编辑应 promote 到父桶，零孤儿 txts
  const rejected = await transform(source, {
    heuristic: msg => (msg.body === '规则：{0} ({1})' ? false : 'message')
  })
  expect(rejected.bodies).toEqual(['已启用', '已停用'])
  expect(rejected.code).toContain('_w_runtime_(0)')
  expect(rejected.code).toContain('_w_runtime_(1)')
})

it('模板插值句外层被 heuristic 拒绝时，两阶段回退不产生孤儿 txts 且内层插值仍正常翻译', async () => {
  const source = `<script setup>const flag = true</script><template><p>Prefix {{ flag ? 'Yes' : 'No' }}</p></template>`
  const result = await transform(source, { heuristic: msg => (msg.body === 'Prefix {0}' ? false : 'message') })
  expect(result.bodies).toEqual(['Yes', 'No'])
  expect(result.code).toContain('_w_runtime_(0)')
  expect(result.code).toContain('_w_runtime_(1)')
})

it('richMessage 成功但 message() 被 heuristic 拒绝且含静态文本时，对称回退到内嵌插值与属性且不拆译静态文本', async () => {
  const source = `<script setup>const ok = true</script><template>
    <p title="Outer tip">Click <a title="Link tip">{{ ok ? 'Here' : 'There' }}</a> now.</p>
  </template>`
  const result = await transform(source, {
    heuristic: msg => (msg.body === 'Click <0>{0}</0> now.' ? false : 'message')
  })
  expect(result.bodies).toEqual(['Outer tip', 'Here', 'There', 'Link tip'])
  expect(result.warn).not.toHaveBeenCalled()
  // 静态文本 Click / now. 未被拆译
  expect(result.bodies).not.toContain('Click')
  expect(result.bodies).not.toContain('now.')
  // 确认生成的 SFC 可正常编译运行
  const app = createApp(component(result.compiled, ['Tip O', 'Ici', 'La', 'Tip L']))
  const root = document.createElement('div')
  app.mount(root)
  try {
    expect(root.querySelector('p')!.getAttribute('title')).toBe('Tip O')
    expect(root.querySelector('a')!.getAttribute('title')).toBe('Tip L')
    expect(root.querySelector('p')!.textContent).toBe('Click Ici now.')
  } finally {
    app.unmount()
  }
})

it('支持 <template> 顶层插值节点提取', async () => {
  const source = `<script setup>const ready = true</script><template>{{ ready ? 'Loaded' : 'Loading' }}</template>`
  const result = await transform(source)
  expect(result.bodies).toEqual(['Loaded', 'Loading'])
  expect(result.warn).not.toHaveBeenCalled()
  const app = createApp(component(result.compiled, ['Chargé', 'Chargement']))
  const root = document.createElement('div')
  app.mount(root)
  try {
    await nextTick()
    expect(root.textContent).toBe('Chargé')
  } finally {
    app.unmount()
  }
})

it('纯图形 <svg>、无静态文案的 <pre>/<code>/v-html 静默跳过，含可翻译文案时仍输出诊断', async () => {
  const silentSource = `<script setup>const code = 'x'; const html = '<b/>'</script><template>
    <div>
      <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M0 0h24v24H0z" /></svg>
      <pre>{{ code }}</pre>
      <code>{{ code }}</code>
      <div v-html="html" />
    </div>
  </template>`
  const silentResult = await transform(silentSource)
  expect(silentResult.bodies).toEqual([])
  expect(silentResult.warn).not.toHaveBeenCalled()

  const svgTextResult = await transform(
    `<script setup>const x = 1</script><template><svg aria-label="Close icon"><path d="M0 0" /></svg></template>`
  )
  expect(svgTextResult.warn).toHaveBeenCalledWith(expect.objectContaining({ code: 'unsupported-template' }))

  const preTextResult = await transform(
    `<script setup>const x = 1</script><template><div v-pre>Hello world!</div></template>`
  )
  expect(preTextResult.warn).toHaveBeenCalledWith(expect.objectContaining({ code: 'unsupported-template' }))
})

it('富文本回退且仅含纯标点分隔符时静默跳过外层告警，并继续提取同级插值内文案', async () => {
  const source = `<script setup>const ok = true; const cls = 'mono'</script><template>
    <span><strong :class="cls">{{ ok ? 'Ready' : 'Idle' }}</strong> · {{ ok ? 'Done' : 'Pending' }}</span>
  </template>`
  const result = await transform(source)
  expect(result.bodies).toEqual(['Ready', 'Idle', 'Done', 'Pending'])
  expect(result.warn).not.toHaveBeenCalled()
})

it('v-text / v-html 携带静态字面量文案时仍输出 unsupported-template 诊断', async () => {
  const vTextResult = await transform(
    `<script setup>const x = 1</script><template><div v-text="'Hello world!'" /></template>`
  )
  expect(vTextResult.warn).toHaveBeenCalledWith(expect.objectContaining({ code: 'unsupported-template' }))

  const vHtmlResult = await transform(
    `<script setup>const x = 1</script><template><div v-html="'<b>Hello world!</b>'" /></template>`
  )
  expect(vHtmlResult.warn).toHaveBeenCalledWith(expect.objectContaining({ code: 'unsupported-template' }))
})

it('富文本回退且直接文本仅为纯标点时，即使子元素含静态文本也继续下钻提取且不告警', async () => {
  const source = `<script setup>const count = 2; const cls = 'mono'</script><template>
    <span><strong :class="cls">Ready</strong> · {{ count }}</span>
  </template>`
  const result = await transform(source)
  expect(result.bodies).toEqual(['Ready'])
  expect(result.warn).not.toHaveBeenCalled()
})
