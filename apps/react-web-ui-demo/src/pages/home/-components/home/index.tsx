import { NAV_SECTIONS, type NavSectionId } from '@greypan/doc-demo-kit/web-ui-catalog'
import {
  codexSidebar,
  icBaselinePhonelink,
  lucideAccessibility,
  lucideArrowRight,
  lucideBell,
  lucideBoxes,
  lucideCheck,
  lucideChevronDown,
  lucideCode,
  lucideHeart,
  lucideInfo,
  lucideKeyboard,
  lucideMoon,
  lucidePencil,
  lucideSearch,
  lucideSlidersHorizontal,
  lucideSparkles,
  lucideStar,
  lucideSun,
  lucideThumbsUp,
  tablerBrandTypescript
} from '@greypan/icons'
import type { WebUiEditableText, WebUiInput, WebUiSegmented, WebUiSelect, WebUiSwitch } from '@greypan/web-ui'
import { toast } from '@greypan/web-ui/components/toast'
import { useNavigate } from '@tanstack/react-router'
import { Fragment, type ReactNode, useEffect, useId, useRef, useState } from 'react'

import Codeblock from '@/components/codeblock'
import { useUiStore } from '@/stores/ui'

import QuickLinkCard from '../quick-link-card'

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

const AGENT_SKILL_COMMAND_NODES = [
  {
    label: 'codeblock' as const,
    lang: 'sh',
    content:
      '<pre class="shiki mdm-code"><code><span class="line"><span class="line-number">1</span><span style="--shiki-light:#6F42C1;--shiki-dark:#B392F0">npx</span><span style="--shiki-light:#032F62;--shiki-dark:#9ECBFF"> skills add pan-Z2l0aHVi/mono --skill greypan-ui</span></span></code></pre>'
  }
]

const AGENT_SKILL_TITLE = 'Agent Skill'
const AGENT_SKILL_NAME = 'greypan-ui'

const AVATAR_SVG =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='96' height='96'%3E%3Cdefs%3E%3ClinearGradient id='g' x1='0' y1='0' x2='1' y2='1'%3E%3Cstop offset='0%25' stop-color='%236366f1'/%3E%3Cstop offset='100%25' stop-color='%233b82f6'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect width='96' height='96' fill='url(%23g)'/%3E%3Ccircle cx='48' cy='40' r='16' fill='%23eef2ff' fill-opacity='0.95'/%3E%3Ccircle cx='48' cy='84' r='26' fill='%23e0e7ff' fill-opacity='0.9'/%3E%3C/svg%3E"

// 产品名、图片替代文本与组件名都是专有名词，中英两版保持一致，因此不进 wuchale 语料。
const PRODUCT_NAME = 'Web UI'
const LOGO_ALT = 'Bo Logo'

// 精选模式展示 16 张卡（4 组 × 4 张：core=general+layout、form、display、feedback），桌面端固定 2 列对称大卡。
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
  const navigate = useNavigate()
  const mobile = useUiStore(state => state.mobile)
  const appearance = useUiStore(state => state.appearance)

  const toastPreviewId = useId()
  const agentSkillHeadingId = useId()
  const [buttonLoading, setButtonLoading] = useState(false)
  const buttonLoadingTimerRef = useRef<number | null>(null)
  const [iconLiked, setIconLiked] = useState(true)
  const [layoutCollapsed, setLayoutCollapsed] = useState(false)
  const [previewThemeOverride, setPreviewThemeOverride] = useState<'light' | 'dark' | null>(null)
  const resolvedPageAppearance: 'light' | 'dark' =
    appearance === 'dark'
      ? 'dark'
      : appearance === 'light'
        ? 'light'
        : typeof window !== 'undefined' &&
            typeof window.matchMedia === 'function' &&
            window.matchMedia('(prefers-color-scheme: dark)').matches
          ? 'dark'
          : 'light'
  const previewAppearance: 'light' | 'dark' = previewThemeOverride ?? resolvedPageAppearance
  const [inputValue, setInputValue] = useState('')
  const [selectValue, setSelectValue] = useState('react')
  const [switchChecked, setSwitchChecked] = useState(true)
  const [segmentedValue, setSegmentedValue] = useState('day')
  const [collapseOpen, setCollapseOpen] = useState(false)
  const [editableValue, setEditableValue] = useState<string | null>(null)
  const [badgeCount, setBadgeCount] = useState(5)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)

  useEffect(
    () => () => {
      if (buttonLoadingTimerRef.current !== null) {
        window.clearTimeout(buttonLoadingTimerRef.current)
        buttonLoadingTimerRef.current = null
      }
    },
    []
  )

  const triggerButtonLoading = () => {
    if (buttonLoading) return
    setButtonLoading(true)
    buttonLoadingTimerRef.current = window.setTimeout(() => {
      setButtonLoading(false)
      buttonLoadingTimerRef.current = null
    }, 900)
  }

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
    '/components/multi-select': () => '多选下拉、胶囊标签、+N 折叠',
    '/components/autocomplete': () => '输入联想与候选过滤',
    '/components/combobox': () => '可输入多选补全、自定义标签',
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
    '/components/progress': () => '线性任务完成度指示',
    '/components/progress-circle': () => '环状与饼状圆形进度指示'
  }

  const renderPreview = (path: string): ReactNode => {
    switch (path) {
      case '/components/button':
        return (
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <web-ui-button variant="primary" size="32" loading={buttonLoading} onClick={triggerButtonLoading}>
              主要按钮
            </web-ui-button>
            <web-ui-button size="32" onClick={triggerButtonLoading}>
              默认按钮
            </web-ui-button>
            <web-ui-button icon size="32" aria-label="搜索" onClick={triggerButtonLoading}>
              <web-ui-icon icon={lucideSearch} size={16}></web-ui-icon>
            </web-ui-button>
          </div>
        )
      case '/components/icon':
        return (
          <div className="flex items-center gap-2">
            <web-ui-button
              icon
              variant="ghost"
              size="32"
              aria-label="喜欢"
              onClick={() => setIconLiked(value => !value)}
            >
              <web-ui-icon
                icon={lucideHeart}
                size={18}
                className={iconLiked ? 'text-(--wui-color-accent)' : 'text-(--wui-color-text-secondary)'}
              ></web-ui-icon>
            </web-ui-button>
            <web-ui-button icon variant="ghost" size="32" aria-label="设为星标">
              <web-ui-icon icon={lucideStar} size={18} className="text-(--wui-color-text-secondary)"></web-ui-icon>
            </web-ui-button>
            <web-ui-button icon variant="ghost" size="32" aria-label="点赞">
              <web-ui-icon icon={lucideThumbsUp} size={18} className="text-(--wui-color-text-secondary)"></web-ui-icon>
            </web-ui-button>
            <web-ui-button icon variant="ghost" size="32" aria-label="更多操作">
              <web-ui-icon icon={lucideBell} size={18} className="text-(--wui-color-text)"></web-ui-icon>
            </web-ui-button>
          </div>
        )
      case '/components/layout':
        return (
          <div className="flex h-28 w-full max-w-[280px] gap-2 overflow-hidden rounded-2xl border border-(--wui-color-border)/60 bg-(--wui-color-page) p-2 shadow-xs">
            <div
              className={`flex shrink-0 flex-col justify-between rounded-lg border border-(--wui-color-border)/70 bg-(--wui-color-surface-sidebar) p-2 shadow-xs transition-[width] duration-200 motion-reduce:transition-none ${
                layoutCollapsed ? 'w-10' : 'w-22'
              }`}
            >
              <div className="flex flex-col gap-1.5 pt-0.5">
                <div className="h-1.5 w-full rounded-full bg-(--wui-color-accent)/80"></div>
                <div className="h-1.5 w-4/5 rounded-full bg-(--wui-color-border)"></div>
                <div className="h-1.5 w-3/5 rounded-full bg-(--wui-color-border)/70"></div>
              </div>
              <div className="flex justify-start">
                <web-ui-button
                  icon
                  variant="ghost"
                  size="24"
                  aria-label="切换侧栏"
                  onClick={() => setLayoutCollapsed(value => !value)}
                >
                  <web-ui-icon icon={codexSidebar} size={13}></web-ui-icon>
                </web-ui-button>
              </div>
            </div>
            <div className="flex flex-1 flex-col gap-2 py-1 pr-1">
              <div className="flex items-center justify-between gap-2">
                <div className="h-2 w-12 rounded-full bg-(--wui-color-surface-secondary)"></div>
                <div className="flex items-center gap-1">
                  <span className="size-1.5 rounded-full bg-(--wui-color-border)"></span>
                  <span className="size-1.5 rounded-full bg-(--wui-color-border)"></span>
                </div>
              </div>
              <div className="grid flex-1 grid-cols-2 gap-2">
                <div className="rounded-lg bg-(--wui-color-surface-secondary)"></div>
                <div className="rounded-lg bg-(--wui-color-surface-secondary)/70"></div>
              </div>
            </div>
          </div>
        )
      case '/components/theme':
        return (
          <web-ui-theme appearance={previewAppearance} className="block">
            <button
              type="button"
              className="flex w-auto max-w-full cursor-pointer items-center justify-center gap-2.5 rounded-2xl border border-(--wui-color-border)/70 bg-(--wui-color-surface) px-5 py-3 text-(--wui-color-text) shadow-xs transition-opacity duration-150 hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--wui-color-accent) motion-reduce:transition-none"
              onClick={() => setPreviewThemeOverride(previewAppearance === 'light' ? 'dark' : 'light')}
            >
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-(--wui-color-surface-secondary)">
                <web-ui-icon icon={previewAppearance === 'light' ? lucideSun : lucideMoon} size={15}></web-ui-icon>
              </span>
              <span className="whitespace-nowrap text-xs font-medium">切换明暗模式</span>
            </button>
          </web-ui-theme>
        )
      case '/components/input':
        return (
          <web-ui-input
            className="w-full max-w-[280px] [--wui-input-width:100%]"
            placeholder="输入文本"
            clearable
            value={inputValue}
            onInput={(event: React.FormEvent<WebUiInput>) => setInputValue(event.currentTarget.value)}
          >
            <web-ui-icon slot="prefix" icon={lucideSearch} size={15}></web-ui-icon>
          </web-ui-input>
        )
      case '/components/select':
        return (
          <web-ui-select
            className="w-full max-w-[240px] [--wui-input-width:100%]"
            value={selectValue}
            aria-label="选择框架"
            onChange={(event: React.ChangeEvent<WebUiSelect>) => setSelectValue(event.currentTarget.value)}
          >
            <web-ui-option value="react" label="React">
              React
            </web-ui-option>
            <web-ui-option value="vue" label="Vue">
              Vue
            </web-ui-option>
            <web-ui-option value="lit" label="Lit">
              Lit
            </web-ui-option>
          </web-ui-select>
        )
      case '/components/switch':
        return (
          <div className="inline-flex items-center justify-center gap-3.5">
            <div className="flex items-center gap-2">
              <span
                className={`size-2 rounded-full transition-colors duration-200 ${
                  switchChecked ? 'bg-(--wui-color-success)' : 'bg-(--wui-color-border)'
                }`}
              ></span>
              <span className="text-xs font-medium text-(--wui-color-text-secondary)">
                {switchChecked ? '已开启' : '已关闭'}
              </span>
            </div>
            <web-ui-switch
              checked={switchChecked}
              aria-label="启用开关"
              onChange={(event: React.ChangeEvent<WebUiSwitch>) => setSwitchChecked(event.currentTarget.checked)}
            ></web-ui-switch>
          </div>
        )
      case '/components/segmented':
        return (
          <web-ui-segmented
            aria-label="周期切换"
            variant="inset"
            value={segmentedValue}
            onInput={(event: React.FormEvent<WebUiSegmented>) => setSegmentedValue(event.currentTarget.value)}
          >
            <web-ui-segmented-trigger value="day">日</web-ui-segmented-trigger>
            <web-ui-segmented-trigger value="week">周</web-ui-segmented-trigger>
            <web-ui-segmented-trigger value="month">月</web-ui-segmented-trigger>
          </web-ui-segmented>
        )
      case '/components/collapse':
        return (
          <web-ui-collapse
            className="w-full max-w-[260px]"
            open={collapseOpen}
            onopen-change={(event: CustomEvent<{ open: boolean }>) => setCollapseOpen(event.detail.open)}
          >
            <web-ui-button full size="32">
              <span>展开内容</span>
              <web-ui-icon
                slot="suffix"
                icon={lucideChevronDown}
                size={14}
                className={collapseOpen ? 'rotate-180' : ''}
              ></web-ui-icon>
            </web-ui-button>
            <div slot="content" className="px-2.5 pt-2.5 text-xs leading-relaxed text-(--wui-color-text-secondary)">
              点击按钮平滑展开或收起内容区域。
            </div>
          </web-ui-collapse>
        )
      case '/components/editable-text':
        return (
          <div className="flex items-center gap-2 border-b border-dashed border-(--wui-color-border) pb-1">
            <web-ui-icon
              icon={lucidePencil}
              size={14}
              className="shrink-0 text-(--wui-color-text-tertiary)"
            ></web-ui-icon>
            <web-ui-editable-text
              className="text-sm font-medium text-(--wui-color-text)"
              value={editableValue ?? '点击就地编辑'}
              aria-label="可编辑文本"
              onChange={(event: React.ChangeEvent<WebUiEditableText>) => setEditableValue(event.currentTarget.value)}
            ></web-ui-editable-text>
          </div>
        )
      case '/components/avatar':
        return (
          <div className="flex items-center gap-3">
            <web-ui-avatar src={AVATAR_SVG} alt="Grey" size={40}></web-ui-avatar>
            <web-ui-avatar name="Grey Pan" size={40}></web-ui-avatar>
            <web-ui-avatar shape="square" alt="Web UI" size={40}></web-ui-avatar>
          </div>
        )
      case '/components/badge':
        return (
          <div className="flex items-center gap-4">
            <web-ui-badge count={badgeCount}>
              <web-ui-button size="32" onClick={() => setBadgeCount(value => (value >= 9 ? 1 : value + 1))}>
                消息
              </web-ui-button>
            </web-ui-badge>
            <web-ui-badge dot>
              <web-ui-button
                icon
                size="32"
                aria-label="消息通知"
                onClick={() => setBadgeCount(value => (value >= 9 ? 1 : value + 1))}
              >
                <web-ui-icon icon={lucideBell} size={16}></web-ui-icon>
              </web-ui-button>
            </web-ui-badge>
          </div>
        )
      case '/components/dialog':
        return (
          <button
            type="button"
            aria-label="打开弹窗预览"
            className="wui-glass flex w-full max-w-[260px] cursor-pointer flex-col gap-2.5 rounded-[24px] bg-(--wui-color-surface-overlay) p-4 text-left transition-transform duration-150 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--wui-color-accent) motion-reduce:transition-none [--wui-glass-corner-radius:24px] [--wui-glass-shadow:var(--wui-shadow-panel)]"
            onClick={() => setDialogOpen(true)}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="h-2.5 w-20 rounded-full bg-(--wui-color-text)/75"></div>
              <span className="size-2 rounded-full bg-(--wui-color-border)"></span>
            </div>
            <div className="flex flex-col gap-1.5 pb-1">
              <div className="h-1.5 w-full rounded-full bg-(--wui-color-surface-secondary)"></div>
              <div className="h-1.5 w-4/5 rounded-full bg-(--wui-color-surface-secondary)"></div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <span className="inline-flex h-7 items-center justify-center rounded-full bg-(--wui-color-surface-secondary) text-xs font-medium text-(--wui-color-text)">
                取消
              </span>
              <span className="inline-flex h-7 items-center justify-center rounded-full bg-(--wui-color-accent) text-xs font-medium text-(--wui-color-on-accent)">
                确认保存
              </span>
            </div>
          </button>
        )
      case '/components/drawer':
        return (
          <button
            type="button"
            aria-label="打开抽屉预览"
            className="relative flex h-26 w-full max-w-[280px] cursor-pointer overflow-hidden rounded-2xl border border-(--wui-color-border)/60 bg-black/14 text-left transition-transform duration-150 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--wui-color-accent) motion-reduce:transition-none dark:bg-black/45"
            onClick={() => setDrawerOpen(true)}
          >
            <div className="flex flex-1 flex-col justify-center gap-1.5 p-3 opacity-45">
              <div className="h-2 w-12 rounded-full bg-(--wui-color-text)/40"></div>
              <div className="h-1.5 w-16 rounded-full bg-(--wui-color-text)/30"></div>
              <div className="h-1.5 w-10 rounded-full bg-(--wui-color-text)/25"></div>
            </div>
            <div className="relative flex w-[164px] shrink-0 flex-col justify-between rounded-l-[22px] bg-(--wui-color-surface) py-3 pl-5 pr-3 shadow-[var(--wui-shadow-panel)]">
              <span
                className="absolute left-2 top-1/2 h-9 w-1 -translate-y-1/2 rounded-full bg-(--wui-color-text)/25"
                aria-hidden="true"
              ></span>
              <div className="flex items-center justify-between gap-2">
                <div className="h-2 w-14 rounded-full bg-(--wui-color-text)/75"></div>
                <span className="size-2 rounded-full bg-(--wui-color-border)"></span>
              </div>
              <div className="flex flex-col gap-1.5">
                <div className="h-1.5 w-full rounded-full bg-(--wui-color-surface-secondary)"></div>
                <div className="h-1.5 w-4/5 rounded-full bg-(--wui-color-surface-secondary)"></div>
              </div>
              <div className="h-2 w-3/5 rounded-full bg-(--wui-color-surface-secondary)"></div>
            </div>
          </button>
        )
      case '/components/tooltip':
        return (
          <div className="flex w-full max-w-[280px] flex-col items-center justify-center gap-2.5 rounded-2xl bg-(--wui-color-surface-secondary) px-5 py-5">
            <div
              role="tooltip"
              className="wui-glass rounded-[22px] bg-(--wui-color-surface-menu) px-2.5 py-1.5 text-[13px] text-(--wui-color-text-secondary) [--wui-color-glass-ring:transparent] [--wui-glass-corner-radius:22px] [--wui-glass-shadow:var(--wui-shadow-panel)]"
            >
              <span>悬停查看补充说明</span>
            </div>
            <web-ui-button size="32">
              <web-ui-icon slot="prefix" icon={lucideInfo} size={15}></web-ui-icon>
              <span>悬停提示</span>
            </web-ui-button>
          </div>
        )
      case '/components/toast':
        return (
          <button
            type="button"
            aria-labelledby={toastPreviewId}
            className="wui-glass flex w-full max-w-[300px] cursor-pointer items-center gap-2.5 rounded-[22px] bg-(--wui-color-surface-overlay) px-4 py-3 text-left transition-transform duration-150 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--wui-color-accent) motion-reduce:transition-none [--wui-glass-corner-radius:22px] [--wui-glass-shadow:var(--wui-shadow-panel)]"
            onClick={() => toast.success('已保存更改', { message: '最新设置已同步生效' })}
          >
            <web-ui-icon icon={lucideCheck} size={16} className="shrink-0 text-(--wui-color-success)"></web-ui-icon>
            <span id={toastPreviewId} className="block min-w-0 flex-1 text-left">
              <span className="block truncate text-xs font-semibold text-(--wui-color-text)">已保存更改</span>
              <span className="block truncate text-xs text-(--wui-color-text-secondary)">最新设置已同步生效</span>
            </span>
          </button>
        )
      default:
        return null
    }
  }

  const mapLinks = (items: (typeof NAV_SECTIONS)[number]['items']) =>
    items.map(item => ({
      path: item.path,
      label: item.label,
      desc: componentDescriptions[item.path] ?? (() => item.zhName)
    }))

  const quickLinkGroups = [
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
    { id: 'touch', icon: lucideSlidersHorizontal, label: () => '支持触摸与手势' },
    { id: 'accessibility', icon: lucideAccessibility, label: () => '无障碍' },
    { id: 'keyboard', icon: lucideKeyboard, label: () => '键盘友好' },
    { id: 'motion', icon: lucideSparkles, label: () => '丝滑动效' }
  ]

  return (
    <div className="max-w-4xl mx-auto py-8 sm:py-12 flex flex-col items-center text-center">
      <div className="group relative mb-7">
        <div className="absolute -inset-1.5 rounded-[34px] bg-linear-to-tr from-[#d96bd9] via-[#9076f5] to-[#4e7ef5] opacity-35 blur-xl transition-opacity duration-[calc(var(--wui-duration-focus,200ms)*2.5)] group-hover:opacity-65 motion-reduce:transition-none sm:rounded-[38px]"></div>
        <img
          src={`${import.meta.env.BASE_URL}bo-transparent.png`}
          alt={LOGO_ALT}
          width={144}
          height={144}
          fetchPriority="high"
          className="relative h-28 w-28 rounded-[28px] border border-(--wui-color-border) bg-(--wui-color-surface) object-contain p-3.5 shadow-xl transition-transform duration-[calc(var(--wui-duration-focus,200ms)*1.5)] group-hover:scale-105 motion-reduce:transition-none motion-reduce:group-hover:scale-100 sm:h-36 sm:w-36 sm:rounded-[32px] sm:p-4"
        />
      </div>

      <h1 className="text-[32px] font-bold tracking-tight text-(--wui-color-text) mb-4 text-balance">{PRODUCT_NAME}</h1>
      <p className="text-sm text-(--wui-color-text-secondary) max-w-2xl leading-relaxed mb-6 text-pretty">
        基于 Web Components 的跨框架 UI 组件库 · React 19 交互示例与文档
      </p>

      <div data-testid="home-hero-actions" className="mb-8 flex flex-wrap items-center justify-center gap-3">
        <web-ui-button
          variant="primary"
          className="[--wui-button-cursor:pointer]"
          onClick={() => void navigate({ to: '/getting-started' })}
        >
          快速开始
        </web-ui-button>
        <web-ui-button className="[--wui-button-cursor:pointer]" onClick={() => void navigate({ to: '/components' })}>
          浏览组件
        </web-ui-button>
      </div>

      <section className="mb-12 w-full text-left" aria-label="安装">
        <Codeblock nodes={[]} preview={false} variants={INSTALL_COMMANDS} switchLabel="包管理器" />
      </section>

      <div
        data-testid="home-features-grid"
        className="grid w-full grid-cols-2 gap-x-4 gap-y-3 mb-14 text-left sm:gap-x-6 xl:grid-cols-4"
      >
        {features.map(feature => (
          <div key={feature.id} className="flex min-w-0 items-center gap-2.5 text-sm text-(--wui-color-text-secondary)">
            <web-ui-icon icon={feature.icon} className="shrink-0 text-(--wui-color-accent)"></web-ui-icon>
            <span className="min-w-0 font-medium leading-snug text-(--wui-color-text)">{feature.label()}</span>
          </div>
        ))}
      </div>

      <section
        data-testid="home-agent-skill"
        aria-labelledby={agentSkillHeadingId}
        className="mb-12 w-full rounded-3xl border border-(--wui-color-border)/70 bg-(--wui-color-surface) p-5 text-left sm:p-6"
      >
        <div className="mb-4 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <span
              className="flex size-9 shrink-0 items-center justify-center rounded-2xl bg-[color-mix(in_srgb,var(--wui-color-accent)_12%,transparent)] text-(--wui-color-accent)"
              aria-hidden="true"
            >
              <web-ui-icon icon={lucideSparkles} size={18}></web-ui-icon>
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 id={agentSkillHeadingId} className="m-0 text-[16px] font-semibold text-(--wui-color-text)">
                  {AGENT_SKILL_TITLE}
                </h2>
                <span className="rounded-full bg-(--wui-color-surface-secondary) px-2.5 py-0.5 font-mono text-xs text-(--wui-color-text-secondary)">
                  {AGENT_SKILL_NAME}
                </span>
              </div>
              <p className="mt-1 mb-0 text-xs leading-relaxed text-(--wui-color-text-secondary) text-pretty">
                为 AI 编程助手提供 @greypan/web-ui 技术契约、Elevated Grouped 审美基线与浮层配方。
              </p>
            </div>
          </div>
          <web-ui-button
            size="32"
            className="shrink-0 self-start sm:self-center [--wui-button-cursor:pointer]"
            onClick={() => void navigate({ to: '/getting-started' })}
          >
            <span>查看使用指南</span>
            <web-ui-icon slot="suffix" icon={lucideArrowRight} size={14}></web-ui-icon>
          </web-ui-button>
        </div>
        <Codeblock nodes={AGENT_SKILL_COMMAND_NODES} preview={false} />
      </section>

      <div className="w-full text-left">
        <div
          data-testid="home-quick-links-grid"
          className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,300px),1fr))] gap-6"
        >
          {quickLinkGroups.map(group => (
            <Fragment key={group.id}>
              <div className="col-span-full flex flex-col items-start gap-y-2 pt-4 first:pt-0">
                <h2 className="text-[20px] font-semibold text-(--wui-color-text)">{group.title()}</h2>
                <span className="text-xs text-(--wui-color-text-tertiary)">{group.description()}</span>
              </div>

              {group.links.map(link => (
                <QuickLinkCard
                  key={link.path}
                  path={link.path}
                  label={link.label}
                  desc={link.desc()}
                  preview={renderPreview(link.path)}
                />
              ))}
            </Fragment>
          ))}
        </div>

        <div className="mt-10 flex justify-center">
          <web-ui-button className="[--wui-button-cursor:pointer]" onClick={() => void navigate({ to: '/components' })}>
            <span>查看全部组件</span>
            <web-ui-icon slot="suffix" icon={lucideArrowRight} size={15}></web-ui-icon>
          </web-ui-button>
        </div>
      </div>

      <web-ui-dialog
        open={dialogOpen}
        heading="确认保存更改？"
        onopen-change={(event: CustomEvent<{ open: boolean }>) => setDialogOpen(event.detail.open)}
      >
        <p className="m-0 text-left text-sm">确认后将立即应用本次修改，之后仍可随时调整。</p>
        <web-ui-button slot="footer" full variant="primary" onClick={() => setDialogOpen(false)}>
          确认保存
        </web-ui-button>
        <web-ui-button slot="footer" full variant="secondary" onClick={() => setDialogOpen(false)}>
          取消
        </web-ui-button>
      </web-ui-dialog>

      <web-ui-drawer
        open={drawerOpen}
        placement={mobile ? 'bottom' : 'right'}
        draggable
        heading="侧边抽屉预览"
        onopen-change={(event: CustomEvent<{ open: boolean }>) => setDrawerOpen(event.detail.open)}
      >
        <p className="m-0 text-left text-sm">支持拖拽关闭与移动端底部弹出，可在组件详情页体验更多配置。</p>
        <web-ui-button slot="footer" full onClick={() => setDrawerOpen(false)}>
          关闭
        </web-ui-button>
      </web-ui-drawer>
    </div>
  )
}

export default Home
