import appScrollbarsOptions from '@greypan/app-scrollbars'
import {
  contentEndGutter,
  createDocSectionHashController,
  createInitialStaticDescriptionGuard,
  createTanStackRouterSectionHashReplace,
  DEFAULT_THEME_ACCENT,
  DOC_CONTENT_CLASS,
  GITHUB_LABEL,
  isComponentGroupActive,
  isNavActive,
  NAV_ITEM_CLASS,
  NAV_SECTION_TITLE_CLASS,
  openGithubRepo,
  webUiBackTopAriaLabel,
  webUiLayoutAriaLabels,
  resolveWebUiRouteSeoDescription,
  scrollActiveSidebarLink,
  syncDocumentSeoMeta,
  type DocSectionHashController,
  type InitialStaticDescriptionGuard,
  type NavItem
} from '@greypan/doc-demo-kit'
import {
  findComponentRoute,
  COMPONENT_SUBDOC_CATALOG,
  findComponentSubdoc,
  NAV_SECTIONS,
  type NavSectionId
} from '@greypan/doc-demo-kit/web-ui-catalog'
import {
  lucideChevronRight,
  lucideLanguages,
  lucideMoon,
  lucideSun,
  lucideSunMoon,
  lucideX
} from '@greypan/icons/lucide'
import { octiconMarkGithub24 } from '@greypan/icons/octicon'
import type { WebUiCollapse, WebUiLayout, WebUiSelect } from '@greypan/web-ui'
import { toast } from '@greypan/web-ui/components/toast'
import { Link, Outlet, useNavigate, useRouter, useRouterState } from '@tanstack/react-router'
import {
  OverlayScrollbarsComponent,
  useOverlayScrollbars,
  type OverlayScrollbarsComponentRef
} from 'overlayscrollbars-react'
import { type CSSProperties, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ErrorBoundary } from 'react-error-boundary'
import { useShallow } from 'zustand/react/shallow'

import { DEMO_FOCUS_RING_INSET_CLASS } from '@/app/focus-ring'
import { useLocale } from '@/i18n/locale'
import { useUiStore } from '@/stores/ui'

import { PreferencesPopover, type PreferencesPopoverHandle } from './components/preferences-popover'
import { RootErrorFallback } from './components/root-error-fallback'
import { RouteProgressBar } from './components/route-progress-bar'
import { Search } from './components/search'

// 语种名按该语言自己的写法给出，两版都不译：误切到读不懂的界面语言时，靠「简体中文」四个字
// 就能找回母语，不必先读懂当前界面上的 "Simplified Chinese"。
const ZH_CN_LABEL = '简体中文'
const EN_LABEL = 'English'

// 章节标题的中文文案留在本端：wuchale 只扫宿主 src，kit 只给结构。
function NavSectionTitle({ id }: { id: NavSectionId }) {
  switch (id) {
    case 'general':
      return <>通用</>
    case 'layout':
      return <>布局</>
    case 'form':
      return <>表单</>
    case 'display':
      return <>展示</>
    case 'feedback':
      return <>反馈</>
  }
}

// 折叠后侧栏内容宽 36px（60px 侧栏去掉 8px 外边距与两侧 8px 内边距）。tooltip 的 trigger
// 按内容收缩，链接不显式定宽会被文字撑开，active 底色与点击区域也会跟着缩水。
interface SidebarNavLinkProps {
  to: string
  label: string
  title?: string
  active: boolean
  collapsed: boolean
  className?: string
  onNavigate: () => void
}

function SidebarNavLink({ to, label, title, active, collapsed, className, onNavigate }: SidebarNavLinkProps) {
  const link = (
    <Link
      to={to}
      className={
        NAV_ITEM_CLASS +
        ` ${DEMO_FOCUS_RING_INSET_CLASS}` +
        (active ? '' : ' hover:bg-(--wui-color-state-layer-hover)') +
        (collapsed ? ' w-9 justify-center' : ' w-full') +
        (className ? ` ${className}` : '')
      }
      data-active={active}
      aria-current={active ? 'page' : undefined}
      aria-label={label}
      title={title}
      onClick={onNavigate}
    >
      <span className={collapsed ? 'w-full truncate text-center text-sm' : 'min-w-0 flex-1 truncate text-sm'}>
        {label}
      </span>
    </Link>
  )

  if (!collapsed) return link

  return (
    <web-ui-tooltip content={label} placement="right" portal>
      {link}
    </web-ui-tooltip>
  )
}

interface SidebarComponentItemProps {
  item: NavItem
  pathname: string
  collapsed: boolean
  expanded: boolean
  onToggle: (path: string, open: boolean) => void
  onNavigate: () => void
}

function SidebarComponentItem({
  item,
  pathname,
  collapsed,
  expanded,
  onToggle,
  onNavigate
}: SidebarComponentItemProps) {
  const collapseRef = useRef<WebUiCollapse | null>(null)
  const entry = findComponentRoute(item.path)
  const subdocs = entry?.subdocs ?? []

  useEffect(() => {
    const el = collapseRef.current
    if (!el) return
    const handleOpenChange = (event: Event) => {
      if (event.target !== event.currentTarget) return
      const detail = (event as CustomEvent<{ open: boolean }>).detail
      if (detail) onToggle(item.path, detail.open)
    }
    el.addEventListener('open-change', handleOpenChange)
    return () => el.removeEventListener('open-change', handleOpenChange)
  }, [item.path, onToggle])

  if (subdocs.length === 0 || collapsed) {
    const active = collapsed ? isComponentGroupActive(pathname, item.path) : isNavActive(pathname, item.path)
    return (
      <SidebarNavLink to={item.path} label={item.label} active={active} collapsed={collapsed} onNavigate={onNavigate} />
    )
  }

  const isLinkActive = isNavActive(pathname, item.path)
  const isRowActive = isLinkActive || (!expanded && isComponentGroupActive(pathname, item.path))

  return (
    <div className="min-w-0" data-nav-group={item.path}>
      <div
        className={
          NAV_ITEM_CLASS +
          ' w-full min-w-0 justify-between pr-1.5' +
          (isRowActive ? '' : ' hover:bg-(--wui-color-state-layer-hover)')
        }
        data-active={isRowActive}
      >
        <Link
          to={item.path}
          className={`${DEMO_FOCUS_RING_INSET_CLASS} flex min-w-0 flex-1 items-center min-h-9 text-left text-(--wui-color-text)`}
          aria-current={isLinkActive ? 'page' : undefined}
          aria-label={item.label}
          onClick={onNavigate}
        >
          <span className="min-w-0 flex-1 truncate text-sm">{item.label}</span>
        </Link>
        <button
          type="button"
          className={`${DEMO_FOCUS_RING_INSET_CLASS} flex size-7 shrink-0 items-center justify-center rounded-full border-0 bg-transparent text-(--wui-color-text-secondary) hover:bg-(--wui-color-state-layer-active)`}
          aria-expanded={expanded}
          aria-label={expanded ? `收起 ${item.label} 子菜单` : `展开 ${item.label} 子菜单`}
          onClick={() => onToggle(item.path, !expanded)}
        >
          <web-ui-icon
            icon={lucideChevronRight}
            size={15}
            className={
              'shrink-0 transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none' +
              (expanded ? ' rotate-90' : '')
            }
          ></web-ui-icon>
        </button>
      </div>
      <web-ui-collapse ref={collapseRef} className="w-full min-w-0" open={expanded}>
        <div slot="content" className="w-full min-w-0 pt-1">
          <div className="grid min-w-0 grid-cols-1 gap-1 pl-3">
            {subdocs.map(sub => (
              <SidebarNavLink
                key={sub.path}
                to={sub.path}
                label={sub.title}
                active={isNavActive(pathname, sub.path)}
                collapsed={false}
                onNavigate={onNavigate}
              />
            ))}
          </div>
        </div>
      </web-ui-collapse>
    </div>
  )
}

export function Root() {
  const { locale, setLocale, pending: localePending } = useLocale()
  const layoutRef = useRef<WebUiLayout | null>(null)
  const layoutAriaLabels = useMemo(() => webUiLayoutAriaLabels(locale), [locale])
  const backToTopAriaLabel = webUiBackTopAriaLabel(locale)

  // React 19 dev 模式会对 JSX 中驼峰命名的 aria* prop 报 Invalid ARIA attribute 警告，
  // 改为通过 ref 同步写入 custom element property。
  useLayoutEffect(() => {
    if (layoutRef.current) {
      layoutRef.current.ariaLabels = layoutAriaLabels
    }
  }, [layoutAriaLabels])
  useLayoutEffect(() => useUiStore.getState().bindViewport(), [])
  const {
    mobile: isMobileSidebar,
    appearance: themeAppearance,
    motion: themeMotion,
    accent: themeAccent,
    onAccent: themeOnAccent,
    sidebarCollapsed,
    sidebarOpen,
    sidebarWidth,
    navCollapsed,
    searchOpen,
    setAppearance,
    setMotion,
    setAccent,
    closeSidebar,
    setSearchOpen,
    applyLayoutEvent
  } = useUiStore(
    useShallow(s => ({
      mobile: s.mobile,
      appearance: s.appearance,
      motion: s.motion,
      accent: s.accent,
      onAccent: s.onAccent,
      sidebarCollapsed: s.sidebarCollapsed,
      sidebarOpen: s.sidebarOpen,
      sidebarWidth: s.sidebarWidth,
      navCollapsed: s.navCollapsed,
      searchOpen: s.searchOpen,
      setAppearance: s.setAppearance,
      setMotion: s.setMotion,
      setAccent: s.setAccent,
      closeSidebar: s.closeSidebar,
      setSearchOpen: s.setSearchOpen,
      applyLayoutEvent: s.applyLayoutEvent
    }))
  )
  const navigate = useNavigate()
  const router = useRouter()
  const [bannerVisible, setBannerVisible] = useState(true)
  const controlsRef = useRef<HTMLDivElement>(null)
  const preferencesPopoverRef = useRef<PreferencesPopoverHandle>(null)
  const docContentRef = useRef<HTMLDivElement>(null)
  const sectionHashRef = useRef<DocSectionHashController | null>(null)
  const navSidebarRef = useRef<OverlayScrollbarsComponentRef<'div'> | null>(null)
  const pathname = useRouterState({
    select: s => (s.resolvedLocation ?? s.location).pathname
  })
  const locationHash = useRouterState({
    select: s => (s.resolvedLocation ?? s.location).hash
  })
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {}
    for (const section of NAV_SECTIONS) {
      for (const item of section.items) {
        if (isComponentGroupActive(pathname, item.path)) {
          initial[item.path] = true
        }
      }
    }
    return initial
  })

  const [prevPathname, setPrevPathname] = useState(pathname)
  if (prevPathname !== pathname) {
    setPrevPathname(pathname)
    for (const section of NAV_SECTIONS) {
      for (const item of section.items) {
        if (isComponentGroupActive(pathname, item.path) && !expandedGroups[item.path]) {
          setExpandedGroups(prev => ({ ...prev, [item.path]: true }))
          break
        }
      }
    }
  }

  const handleToggleGroup = useCallback((path: string, open: boolean) => {
    setExpandedGroups(prev => ({ ...prev, [path]: open }))
  }, [])

  // 整页 scrollbar 接管的是 document 的滚动元素，不是某个 DOM 容器，所以没有可渲染的宿主元素，
  // 只能直接初始化 body。
  const [initPageScrollbars] = useOverlayScrollbars({ options: appScrollbarsOptions })
  useEffect(() => {
    initPageScrollbars(document.body)
  }, [initPageScrollbars])

  const isFirstSidebarScrollRef = useRef(true)
  const initialDescriptionGuardRef = useRef<InitialStaticDescriptionGuard | null>(null)

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      const block = isFirstSidebarScrollRef.current ? 'center' : 'nearest'
      isFirstSidebarScrollRef.current = false
      scrollActiveSidebarLink(navSidebarRef.current, { block })
    })
    return () => cancelAnimationFrame(id)
  }, [pathname])

  useEffect(() => {
    const controller = createDocSectionHashController({
      getContainer: () => docContentRef.current,
      replaceHash: createTanStackRouterSectionHashReplace(router)
    })
    sectionHashRef.current = controller
    controller.start()
    return () => {
      controller.stop()
      sectionHashRef.current = null
    }
  }, [router])

  useEffect(() => {
    sectionHashRef.current?.syncRoute()
  }, [pathname, locationHash])

  const routeTitle = useRouterState({
    select: s => {
      const last = s.matches.at(-1)
      if (last?.staticData.title) return last.staticData.title
      const params = last?.params as { component?: string; subdoc?: string } | undefined
      if (params?.component && params?.subdoc) {
        return findComponentSubdoc(params.component, params.subdoc)?.title
      }
      return params?.component ? findComponentRoute(params.component)?.title : undefined
    }
  })

  const updateThemeAppearance = (event: React.ChangeEvent<WebUiSelect>) => {
    setAppearance(event.currentTarget.value)
  }

  const updateLocale = (event: React.ChangeEvent<WebUiSelect>) => {
    const next = event.currentTarget.value
    event.currentTarget.value = locale
    if (next === 'zh-CN' || next === 'en') {
      void setLocale(next).catch(error => {
        console.error('Language switch failed', error)
        toast.error('语言切换失败', { message: '请刷新页面后重试' })
      })
    }
  }

  // layout 的三个 sidebar 事件统一交给 shell 状态机：事件过滤（只采信自己层的冒泡）与提交都在 kit。
  const updateSidebarCollapsed = (event: CustomEvent<{ collapsed: boolean }>) => applyLayoutEvent(event)

  const updateSidebarOpen = (event: CustomEvent<{ open: boolean }>) => applyLayoutEvent(event)

  // 拖拽调宽的受控回写 + 持久化（仅桌面端生效）都由 shell 状态机处理。
  const updateSidebarWidth = (event: CustomEvent<{ width: string }>) => applyLayoutEvent(event)

  const baseTitle =
    routeTitle === 'Home'
      ? locale === 'en'
        ? 'Home'
        : '首页'
      : routeTitle === 'Components'
        ? locale === 'en'
          ? 'Components'
          : '组件总览'
        : (routeTitle ?? (locale === 'en' ? 'Page Not Found' : '页面未找到'))
  const resolvedTitle = `${baseTitle} · Web UI (React)`
  const brandLogoWebpSrc = `${import.meta.env.BASE_URL}bo-transparent.webp`
  const brandLogoSrc = `${import.meta.env.BASE_URL}bo-transparent.png`
  const routeSeoInfo = (() => {
    const origin = (import.meta.env.VITE_SITE_ORIGIN || 'https://greypan.com').trim().replace(/\/+$/, '')
    const base = import.meta.env.BASE_URL.endsWith('/') ? import.meta.env.BASE_URL : `${import.meta.env.BASE_URL}/`
    const slug = pathname.replace(/^\/+/, '').replace(/\/+$/, '')
    const subdocMatch = slug.match(/^components\/([^/]+)\/([^/]+)$/)
    if (subdocMatch) {
      const meta = COMPONENT_SUBDOC_CATALOG.find(item => item.slug === subdocMatch[2])
      if (meta && meta.canonicalParent !== subdocMatch[1]) {
        return {
          canonicalUrl: `${origin}${base}components/${meta.canonicalParent}/${meta.slug}/`,
          isAlias: true
        }
      }
    }
    return {
      canonicalUrl: slug ? `${origin}${base}${slug}/` : `${origin}${base}home/`,
      isAlias: false
    }
  })()
  const { canonicalUrl, isAlias: isAliasRoute } = routeSeoInfo

  const themeAccentStyle: CSSProperties | undefined =
    themeAccent === DEFAULT_THEME_ACCENT
      ? undefined
      : ({
          '--wui-color-accent': themeAccent,
          '--wui-color-on-accent': themeOnAccent
        } as CSSProperties)

  // 同步到 document.documentElement，覆盖挂载在 document.body 的 fallback overlay；默认蓝保留 web-ui-theme 原生分档。
  useLayoutEffect(() => {
    const rootStyle = document.documentElement.style
    if (themeAccent === DEFAULT_THEME_ACCENT) {
      rootStyle.removeProperty('--wui-color-accent')
      rootStyle.removeProperty('--wui-color-on-accent')
    } else {
      rootStyle.setProperty('--wui-color-accent', themeAccent)
      rootStyle.setProperty('--wui-color-on-accent', themeOnAccent)
    }
    return () => {
      rootStyle.removeProperty('--wui-color-accent')
      rootStyle.removeProperty('--wui-color-on-accent')
    }
  }, [themeAccent, themeOnAccent])

  useEffect(() => {
    if (searchOpen) preferencesPopoverRef.current?.hide()
  }, [searchOpen])

  useEffect(() => {
    const existingCanonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')
    if (!routeTitle) {
      existingCanonical?.remove()
    } else {
      let canonicalLink = existingCanonical
      if (!canonicalLink) {
        canonicalLink = document.createElement('link')
        canonicalLink.setAttribute('rel', 'canonical')
        document.head.appendChild(canonicalLink)
      }
      canonicalLink.setAttribute('href', canonicalUrl)
    }

    let ogUrlMeta = document.head.querySelector<HTMLMetaElement>('meta[property="og:url"]')
    if (!ogUrlMeta) {
      ogUrlMeta = document.createElement('meta')
      ogUrlMeta.setAttribute('property', 'og:url')
      document.head.appendChild(ogUrlMeta)
    }
    ogUrlMeta.setAttribute('content', canonicalUrl)

    let robotsMeta = document.head.querySelector<HTMLMetaElement>('meta[name="robots"]')
    if (!robotsMeta) {
      robotsMeta = document.createElement('meta')
      robotsMeta.setAttribute('name', 'robots')
      document.head.appendChild(robotsMeta)
    }
    robotsMeta.setAttribute(
      'content',
      routeTitle && !isAliasRoute
        ? 'index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1'
        : 'noindex,follow'
    )
  }, [canonicalUrl, isAliasRoute, routeTitle])

  useEffect(() => {
    const slug = pathname.replace(/^\/+/, '').replace(/\/+$/, '')
    const compMatch = slug.match(/^components\/([^/]+)(?:\/([^/]+))?$/)
    const description = resolveWebUiRouteSeoDescription({
      framework: 'React 19',
      locale,
      pathname,
      componentSlug: compMatch?.[1],
      subdocSlug: compMatch?.[2]
    })
    const guard = (initialDescriptionGuardRef.current ??= createInitialStaticDescriptionGuard('zh-CN'))
    syncDocumentSeoMeta({
      title: resolvedTitle,
      description,
      preserveExistingDescription: guard.shouldPreserve(locale, pathname, Boolean(routeTitle))
    })
  }, [locale, pathname, resolvedTitle, routeTitle])

  return (
    <web-ui-theme appearance={themeAppearance} motion={themeMotion} style={themeAccentStyle}>
      <div className="min-h-screen bg-(--wui-color-page) text-(--wui-color-text)">
        <title>{resolvedTitle}</title>
        <RouteProgressBar />
        <ErrorBoundary FallbackComponent={RootErrorFallback}>
          <web-ui-layout
            ref={layoutRef}
            mobile={isMobileSidebar}
            className="mobile:[--wui-layout-sidebar-content-padding:8px_20px_8px_8px] mobile:[--wui-layout-sidebar-radius:calc(18px_+_8px)]"
            sidebarCollapsible
            header-glow
            sidebarCollapsed={sidebarCollapsed}
            sidebarOpen={sidebarOpen}
            sidebarWidth={sidebarWidth}
            sidebar-resizable
            sidebar-min-width="120px"
            sidebar-max-width="400px"
            onsidebar-collapsed-change={updateSidebarCollapsed}
            onsidebar-open-change={updateSidebarOpen}
            onsidebar-width-change={updateSidebarWidth}
          >
            {bannerVisible ? (
              <div
                slot="banner"
                className="grid grid-cols-[24px_minmax(0,1fr)_24px] items-center gap-2 bg-[color-mix(in_srgb,var(--wui-color-accent)_10%,var(--wui-color-page))] px-3 py-1.5 text-xs text-(--wui-color-accent) sm:px-4 sm:py-2 sm:text-sm"
              >
                <web-ui-button
                  className="col-start-2 row-start-1 justify-self-center [--wui-button-color:var(--wui-color-accent)] [--wui-button-cursor:pointer] [--wui-font-size:12px] sm:[--wui-font-size:14px]"
                  size="24"
                  variant="ghost"
                  onClick={() => void navigate({ to: '/changelog' })}
                >
                  Web UI React 19 · 查看更新日志 →
                </web-ui-button>
                <web-ui-button
                  className="col-start-3 row-start-1 justify-self-end"
                  size="24"
                  icon
                  variant="ghost"
                  aria-label="关闭横幅"
                  onClick={() => setBannerVisible(false)}
                >
                  <web-ui-icon className="text-(--wui-color-accent)" icon={lucideX}></web-ui-icon>
                </web-ui-button>
              </div>
            ) : null}
            {/* 移动端靠 flex-1 + min-w-0 在 layout header 内自适应剩余宽度，避免 100vw 遇滚动条裁切；
                纵向内边距与 layout 的 `.mobile-toggle` 上间距（8px）一致，右侧控件与切换按钮同高对齐。 */}
            <div
              slot="header"
              className="@container/header flex h-full w-full items-center justify-end gap-2 px-4 py-2 mobile:w-auto mobile:flex-1 mobile:min-w-0 mobile:gap-1.5 mobile:pl-1 mobile:pr-2 mobile:py-2"
            >
              <div
                ref={controlsRef}
                className="flex min-w-0 items-center gap-2 @max-xs/header:gap-1 @max-2xs/header:gap-0"
              >
                <div
                  className={
                    searchOpen
                      ? 'flex items-center gap-2 mobile:hidden'
                      : 'flex items-center gap-2 @max-xs/header:gap-1 @max-2xs/header:gap-0'
                  }
                >
                  <web-ui-button
                    icon
                    variant="ghost"
                    className="[--wui-button-cursor:pointer]"
                    aria-label={GITHUB_LABEL}
                    onClick={openGithubRepo}
                  >
                    <web-ui-icon icon={octiconMarkGithub24} size={18} aria-hidden="true"></web-ui-icon>
                  </web-ui-button>
                  <web-ui-select
                    icon
                    value={locale}
                    disabled={localePending}
                    aria-busy={localePending ? 'true' : 'false'}
                    aria-label="全局语言"
                    onChange={updateLocale}
                  >
                    <web-ui-icon slot="trigger" icon={lucideLanguages} size={18}></web-ui-icon>
                    <web-ui-option value="zh-CN" label={ZH_CN_LABEL}>
                      {ZH_CN_LABEL}
                    </web-ui-option>
                    <web-ui-option value="en" label={EN_LABEL}>
                      {EN_LABEL}
                    </web-ui-option>
                  </web-ui-select>
                  <web-ui-select
                    icon
                    value={themeAppearance}
                    placement="bottom"
                    aria-label="全局主题"
                    onChange={updateThemeAppearance}
                  >
                    <web-ui-icon
                      slot="trigger"
                      icon={
                        themeAppearance === 'light'
                          ? lucideSun
                          : themeAppearance === 'dark'
                            ? lucideMoon
                            : lucideSunMoon
                      }
                      size={18}
                    ></web-ui-icon>
                    {/* 外观名称由 Wuchale 壳文案统一翻译成 Light / Dark。 */}
                    <web-ui-option value="light" label="浅色模式">
                      浅色模式
                    </web-ui-option>
                    <web-ui-option value="dark" label="深色模式">
                      深色模式
                    </web-ui-option>
                    <web-ui-option value="system" label="跟随系统">
                      跟随系统
                    </web-ui-option>
                  </web-ui-select>
                  <PreferencesPopover
                    ref={preferencesPopoverRef}
                    accent={themeAccent}
                    motion={themeMotion}
                    onAccentChange={setAccent}
                    onMotionChange={setMotion}
                  />
                  <span className="sr-only" role="status">
                    {localePending ? '正在切换语言' : ''}
                  </span>
                </div>
                <Search controls={controlsRef} open={searchOpen} onOpenChange={setSearchOpen} />
              </div>
            </div>
            <div slot="sidebar" className="relative z-20 flex h-full min-h-0 flex-col" aria-label="应用导航">
              <div className="shrink-0 px-2 pt-2 pb-1 mobile:px-0 mobile:pt-0">
                {navCollapsed ? (
                  <web-ui-tooltip portal placement="right" content={/* @wc-ignore */ 'Web UI · React'}>
                    <Link
                      to="/home"
                      data-brand-masthead=""
                      className={`${DEMO_FOCUS_RING_INSET_CLASS} flex w-9 items-center rounded-xl px-2 py-2`}
                      aria-label={/* @wc-ignore */ 'Web UI · React'}
                      onClick={closeSidebar}
                    >
                      <picture className="shrink-0">
                        <source srcSet={brandLogoWebpSrc} type="image/webp" />
                        <img
                          src={brandLogoSrc}
                          alt=""
                          width={20}
                          height={20}
                          className="h-5 w-5 shrink-0 object-contain"
                        />
                      </picture>
                    </Link>
                  </web-ui-tooltip>
                ) : (
                  <Link
                    to="/home"
                    data-brand-masthead=""
                    className={`${DEMO_FOCUS_RING_INSET_CLASS} flex items-center gap-2 rounded-xl px-2 py-2 text-sm font-semibold text-(--wui-color-text)`}
                    onClick={closeSidebar}
                  >
                    <picture className="shrink-0">
                      <source srcSet={brandLogoWebpSrc} type="image/webp" />
                      <img
                        src={brandLogoSrc}
                        alt=""
                        width={20}
                        height={20}
                        className="h-5 w-5 shrink-0 object-contain"
                      />
                    </picture>
                    <span className="truncate">{/* @wc-ignore */ 'Web UI'}</span>
                    <span className="text-xs font-normal text-(--wui-color-text-secondary)">
                      {/* @wc-ignore */ 'React'}
                    </span>
                  </Link>
                )}
              </div>
              <OverlayScrollbarsComponent
                ref={navSidebarRef}
                options={appScrollbarsOptions}
                className="min-h-0 flex-1 overflow-y-auto px-2 pt-1 pb-2 mobile:px-0 mobile:pb-0"
              >
                <nav className="grid min-w-0 grid-cols-1 gap-1" aria-label="主导航">
                  <SidebarNavLink
                    to="/home"
                    label="首页"
                    active={isNavActive(pathname, '/home')}
                    collapsed={navCollapsed}
                    title={navCollapsed ? undefined : '首页'}
                    onNavigate={closeSidebar}
                  />
                  <SidebarNavLink
                    to="/components"
                    label="组件总览"
                    active={isNavActive(pathname, '/components')}
                    collapsed={navCollapsed}
                    title={navCollapsed ? undefined : '组件总览'}
                    onNavigate={closeSidebar}
                  />
                  <SidebarNavLink
                    to="/getting-started"
                    label="快速开始"
                    active={isNavActive(pathname, '/getting-started')}
                    collapsed={navCollapsed}
                    title={navCollapsed ? undefined : '快速开始'}
                    onNavigate={closeSidebar}
                  />
                  <SidebarNavLink
                    to="/changelog"
                    label="更新日志"
                    active={isNavActive(pathname, '/changelog')}
                    collapsed={navCollapsed}
                    title={navCollapsed ? undefined : '更新日志'}
                    onNavigate={closeSidebar}
                  />
                  {NAV_SECTIONS.map((section, index) => (
                    <div
                      key={section.id}
                      role="group"
                      aria-labelledby={`nav-section-${section.id}`}
                      className="grid gap-1"
                    >
                      {navCollapsed && index > 0 ? (
                        <div className="mx-2 my-1 h-px bg-(--wui-color-border)" aria-hidden="true" />
                      ) : null}
                      <h2
                        id={`nav-section-${section.id}`}
                        className={NAV_SECTION_TITLE_CLASS + (navCollapsed ? ' sr-only' : '')}
                      >
                        <NavSectionTitle id={section.id} />
                      </h2>
                      {section.items.map(item => (
                        <SidebarComponentItem
                          key={item.path}
                          item={item}
                          pathname={pathname}
                          collapsed={navCollapsed}
                          expanded={Boolean(expandedGroups[item.path])}
                          onToggle={handleToggleGroup}
                          onNavigate={closeSidebar}
                        />
                      ))}
                    </div>
                  ))}
                </nav>
              </OverlayScrollbarsComponent>
            </div>
            {/* 正文 gutter 归 shell 所有：`web-ui-layout` 的 main 不带 padding，逐页加会漏页。 */}
            <div
              ref={docContentRef}
              className={DOC_CONTENT_CLASS}
              style={{ '--demo-content-end-gutter': contentEndGutter(sidebarWidth, navCollapsed) } as CSSProperties}
            >
              <Outlet />
            </div>
          </web-ui-layout>
        </ErrorBoundary>
        <web-ui-back-top aria-label={backToTopAriaLabel}></web-ui-back-top>
      </div>
    </web-ui-theme>
  )
}
