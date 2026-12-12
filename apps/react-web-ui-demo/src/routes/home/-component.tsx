import { NAV_SECTIONS, type NavSectionId } from '@greypan/doc-demo-kit/web-ui-catalog'
import {
  lucideAccessibility,
  lucideBoxes,
  lucideCode,
  lucideKeyboard,
  lucideLayoutGrid,
  lucideSlidersHorizontal,
  icBaselinePhonelink,
  lucideSparkles,
  tablerBrandTypescript
} from '@greypan/web-ui/icons'
import { Fragment, useState } from 'react'

import Codeblock from '@/components/codeblock'
import QuickLinkCard from '@/components/quick-link-card'

const INSTALL_COMMANDS = [
  ['npm', 'npm install @greypan/web-ui'],
  ['pnpm', 'pnpm add @greypan/web-ui'],
  ['bun', 'bun add @greypan/web-ui'],
  ['yarn', 'yarn add @greypan/web-ui']
].map(([name, command]) => ({
  value: name!,
  label: name!,
  node: {
    label: 'codeblock' as const,
    lang: name,
    content: `<pre class="shiki mdm-code"><code><span class="line"><span class="line-number">1</span><span style="--shiki-light:#6F42C1;--shiki-dark:#B392F0">${name}</span><span style="--shiki-light:#032F62;--shiki-dark:#9ECBFF">${command!.slice(name!.length)}</span></span></code></pre>`
  }
}))

// 产品名、图片替代文本与组件名都是专有名词，中英两版保持一致，因此不进 wuchale 语料。
const PRODUCT_NAME = 'Web UI'
const LOGO_ALT = 'Bo Logo'

// 精选模式展示 16 张卡（4 组 × 4 张：core=general+layout、form、display、feedback），在 sm:grid-cols-2 与 2xl:grid-cols-3 下提供更宽的卡片阅读宽度。
const FEATURED_COMPONENT_PATHS = new Set([
  '/components/button',
  '/components/icon',
  '/components/layout',
  '/components/theme',
  '/components/input',
  '/components/select',
  '/components/switch',
  '/components/segmented',
  '/components/collapse',
  '/components/editable-text',
  '/components/avatar',
  '/components/badge',
  '/components/dialog',
  '/components/drawer',
  '/components/tooltip',
  '/components/toast'
])

function Home() {
  const [showAll, setShowAll] = useState(false)

  /*
   * 标题与描述在组件体内求值，而不是放在模块级常量里：wuchale 的译文随当前语种变化，
   * 模块初始化只求值一次；而 React Compiler 又会把「模块级常量上的函数调用」当成无依赖
   * 的纯计算缓存住，切语种后这些文案会停在首帧语言。放进渲染体后，注入的 runtime 读取
   * 成为组件的依赖，语种变化时随其它壳文案一起重算。
   */
  const sectionMeta: Record<NavSectionId, { title: () => string; description: () => string }> = {
    general: { title: () => '通用', description: () => '基础交互与图标' },
    layout: { title: () => '布局', description: () => '页面骨架与主题' },
    form: { title: () => '表单', description: () => '输入、选择与开关' },
    display: { title: () => '展示', description: () => '信息呈现与排版' },
    feedback: { title: () => '反馈', description: () => '浮层、菜单与状态' }
  }

  const coreGroupMeta = {
    title: () => '核心基础',
    description: () => '基础交互、布局与主题'
  }

  const componentDescriptions: Record<string, () => string> = {
    '/components/button': () => '变体、尺寸、图标、加载状态',
    '/components/icon': () => '图标集与尺寸着色的统一载体',
    '/components/layout': () => '响应式布局',
    '/components/back-top': () => '回到页面或容器顶部',
    '/components/theme': () => '深浅外观、动效偏好',
    '/components/input': () => '输入、清除、前后缀',
    '/components/textarea': () => '多行文本输入与自适应高度',
    '/components/input-number': () => '步进按钮与数值范围控制',
    '/components/select': () => '下拉选择、键盘导航',
    '/components/autocomplete': () => '输入联想与候选过滤',
    '/components/switch': () => '开关状态、拖拽切换',
    '/components/slider': () => '连续或步进数值滑动调节',
    '/components/radio': () => '互斥单选与分组联动',
    '/components/checkbox': () => '多项勾选与全选状态',
    '/components/segmented': () => '分段选择、拖拽切换',
    '/components/collapse': () => '手风琴与可折叠内容面板',
    '/components/editable-text': () => '点击即改的行内编辑文本',
    '/components/empty': () => '无数据时的占位与引导',
    '/components/grouped-text': () => '按字符类别分组排版展示',
    '/components/middle-ellipsis': () => '保留首尾的中间文本省略',
    '/components/svg-draw-lines': () => '路径描边动画效果',
    '/components/avatar': () => '图片、首字母与回退头像',
    '/components/badge': () => '角标数字、状态点与计数',
    '/components/dialog': () => '弹窗、确认、信息展示',
    '/components/drawer': () => '侧滑面板、拖拽关闭',
    '/components/tooltip': () => '悬停提示、焦点说明',
    '/components/popover': () => '点击或悬停触发的富内容浮层',
    '/components/dropdown': () => '触发式下拉操作菜单',
    '/components/context-menu': () => '右键触发的上下文菜单',
    '/components/toast': () => '轻量、响应式的全局通知',
    '/components/image-preview': () => '多图预览、滑动切换、手势缩放',
    '/components/shake': () => '校验失败或提示时的抖动反馈',
    '/components/spinner': () => '加载中的等待提示',
    '/components/progress': () => '线性任务完成度指示'
  }

  const mapLinks = (items: (typeof NAV_SECTIONS)[number]['items']) =>
    items.map(item => ({
      path: item.path,
      label: item.label,
      desc: componentDescriptions[item.path] ?? (() => item.zhName)
    }))

  const quickLinkGroups = showAll
    ? NAV_SECTIONS.map(section => {
        const meta = sectionMeta[section.id]
        return {
          id: section.id,
          title: meta.title,
          description: meta.description,
          links: mapLinks(section.items)
        }
      })
    : [
        {
          id: 'core',
          title: coreGroupMeta.title,
          description: coreGroupMeta.description,
          links: mapLinks(
            NAV_SECTIONS.filter(section => section.id === 'general' || section.id === 'layout').flatMap(section =>
              section.items.filter(item => FEATURED_COMPONENT_PATHS.has(item.path))
            )
          )
        },
        ...NAV_SECTIONS.filter(section => section.id !== 'general' && section.id !== 'layout').map(section => {
          const meta = sectionMeta[section.id]
          return {
            id: section.id,
            title: meta.title,
            description: meta.description,
            links: mapLinks(section.items.filter(item => FEATURED_COMPONENT_PATHS.has(item.path)))
          }
        })
      ]

  // 能力项与卡片文案同一理由：在渲染体内求值，wuchale runtime 才是组件的依赖。
  const features = [
    { id: 'cross-framework', icon: lucideCode, label: () => '跨框架一致' },
    { id: 'typescript', icon: tablerBrandTypescript, label: () => 'TypeScript 类型安全' },
    { id: 'atomic', icon: lucideBoxes, label: () => '原子组件' },
    { id: 'pointer', icon: icBaselinePhonelink, label: () => '响应式设计' },
    { id: 'touch', icon: lucideSlidersHorizontal, label: () => '支持触摸&手势' },
    { id: 'accessibility', icon: lucideAccessibility, label: () => '无障碍' },
    { id: 'keyboard', icon: lucideKeyboard, label: () => '键盘友好' },
    { id: 'motion', icon: lucideSparkles, label: () => '丝滑动效' }
  ]

  return (
    <div className="max-w-4xl mx-auto px-6 py-12 flex flex-col items-center text-center">
      <div className="group relative mb-7">
        <div className="absolute -inset-1.5 rounded-[34px] bg-linear-to-tr from-[#d96bd9] via-[#9076f5] to-[#4e7ef5] opacity-35 blur-xl transition-opacity duration-[calc(var(--wui-duration-focus,200ms)*2.5)] group-hover:opacity-65 motion-reduce:transition-none sm:rounded-[38px]"></div>
        <img
          src={`${import.meta.env.BASE_URL}bo-transparent.png`}
          alt={LOGO_ALT}
          className="relative h-28 w-28 rounded-[28px] border border-(--wui-color-border) bg-(--wui-color-surface) object-contain p-3.5 shadow-xl transition-transform duration-[calc(var(--wui-duration-focus,200ms)*1.5)] group-hover:scale-105 motion-reduce:transition-none motion-reduce:group-hover:scale-100 sm:h-36 sm:w-36 sm:rounded-[32px] sm:p-4"
        />
      </div>

      <h1 className="text-[32px] font-bold tracking-tight text-(--wui-color-text) mb-4 text-balance">{PRODUCT_NAME}</h1>
      <p className="text-sm text-(--wui-color-text-secondary) max-w-2xl leading-relaxed mb-8 text-pretty">
        基于 Web Components 的跨框架 UI 组件库 · React 19 交互示例与文档
      </p>

      <section className="mb-12 w-full text-left" aria-label="安装">
        <Codeblock nodes={[]} preview={false} variants={INSTALL_COMMANDS} switchLabel="包管理器" />
      </section>

      <div className="grid w-full grid-cols-1 gap-x-6 gap-y-3 mb-12 text-left md:grid-cols-2 xl:grid-cols-4">
        {features.map(feature => (
          <div key={feature.id} className="flex min-w-0 items-center gap-2.5 text-sm text-(--wui-color-text-secondary)">
            <web-ui-icon icon={feature.icon} className="shrink-0 text-(--wui-color-accent)"></web-ui-icon>
            <span className="min-w-0 font-medium leading-snug text-(--wui-color-text)">{feature.label()}</span>
          </div>
        ))}
      </div>

      <div className="w-full text-left">
        <div className="flex flex-col items-center gap-1.5 mb-10">
          <div className="flex items-center justify-center gap-2 text-sm font-semibold text-(--wui-color-text-secondary)">
            <web-ui-icon icon={lucideLayoutGrid}></web-ui-icon>
            <span>快速预览</span>
          </div>
          <span className="text-xs text-(--wui-color-text-tertiary)">{showAll ? '全部组件' : '精选组件'}</span>
        </div>

        <div data-testid="home-quick-links-grid" className="grid grid-cols-1 sm:grid-cols-2 2xl:grid-cols-3 gap-6">
          {quickLinkGroups.map(group => (
            <Fragment key={group.id}>
              <div className="col-span-full flex flex-col items-start gap-y-2 pt-4 first:pt-0">
                <h2 className="text-[20px] font-semibold text-(--wui-color-text)">{group.title()}</h2>
                <span className="text-xs text-(--wui-color-text-tertiary)">{group.description()}</span>
              </div>

              {group.links.map(link => (
                <QuickLinkCard key={link.path} path={link.path} label={link.label} desc={link.desc()} />
              ))}
            </Fragment>
          ))}
        </div>

        <div className="mt-10 flex justify-center">
          <web-ui-button variant="secondary" onClick={() => setShowAll(prev => !prev)}>
            {showAll ? '收起' : '查看全部 34 个组件'}
          </web-ui-button>
        </div>
      </div>
    </div>
  )
}

export default Home
