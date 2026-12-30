import { lucideArrowUpRight } from '@greypan/icons/lucide'

import { interweaveImageUrl } from '@/utils/media'

import { IW_SECTION_HEADING_CLASS, SITE_FOCUS_RING_CLASS } from '../-styles/classes'
import { RELEASES_FALLBACK_URL, REPO_URL, formatFileSize, useLatestInterweaveRelease } from '../-utils/releases'

export function DownloadSection() {
  const { status, release, platform } = useLatestInterweaveRelease()

  const logoSrc = interweaveImageUrl('logo.png', 44)
  const isLoading = status === 'loading' && !release
  const releasePageHref = release?.releaseUrl ?? RELEASES_FALLBACK_URL
  const macosAsset = release?.macosAsset ?? null
  const windowsAsset = release?.windowsAsset ?? null
  const linuxAsset = release?.linuxAsset ?? null
  const macosSize = macosAsset ? formatFileSize(macosAsset.sizeBytes) : ''
  const windowsSize = windowsAsset ? formatFileSize(windowsAsset.sizeBytes) : ''
  const linuxSize = linuxAsset ? formatFileSize(linuxAsset.sizeBytes) : ''
  const highlightedPlatform = platform === 'windows' || platform === 'linux' ? platform : 'macos'

  const platforms = [
    {
      id: 'macos',
      name: 'macOS',
      detail: macosSize ? `Apple Silicon (arm64) · DMG · ${macosSize}` : 'Apple Silicon (arm64) · DMG',
      minOs: /* @wc-include */ 'macOS 12.0 及以上',
      href: macosAsset?.downloadUrl ?? releasePageHref,
      directDownloadName: macosAsset?.name,
      cta: isLoading
        ? '正在获取最新版本…'
        : macosAsset && release
          ? `下载 macOS 预览版 (${release.version})`
          : '获取 macOS 预览版',
      highlighted: highlightedPlatform === 'macos'
    },
    {
      id: 'windows',
      name: 'Windows',
      detail: windowsSize ? `Windows x64 · EXE · ${windowsSize}` : 'Windows x64 · EXE',
      minOs: 'Windows 10 及以上',
      href: windowsAsset?.downloadUrl ?? releasePageHref,
      directDownloadName: windowsAsset?.name,
      cta: isLoading
        ? '正在获取最新版本…'
        : windowsAsset && release
          ? `下载 Windows 预览版 (${release.version})`
          : '获取 Windows 预览版',
      highlighted: highlightedPlatform === 'windows'
    },
    {
      id: 'linux',
      name: 'Linux',
      detail: linuxSize ? `Linux x64 · DEB · ${linuxSize}` : 'Linux x64 · DEB',
      minOs: 'Ubuntu 24.04+ / Debian 13+',
      href: linuxAsset?.downloadUrl ?? releasePageHref,
      directDownloadName: linuxAsset?.name,
      cta: isLoading
        ? '正在获取最新版本…'
        : linuxAsset && release
          ? `下载 Linux 预览版 (${release.version})`
          : '获取 Linux 预览版',
      highlighted: highlightedPlatform === 'linux'
    }
  ]

  const orderedPlatforms = [
    ...platforms.filter(item => item.highlighted),
    ...platforms.filter(item => !item.highlighted)
  ]

  const upcomingPlatforms = [
    { id: 'ios', name: 'iOS', status: '敬请期待' },
    { id: 'android', name: 'Android', status: '敬请期待' }
  ]

  return (
    <section id="download" className="scroll-mt-20 mx-auto max-w-[1160px] px-5 pt-14 pb-20 sm:px-8 sm:pt-20 sm:pb-28">
      <div className="mb-10 sm:mb-12">
        <p className="text-xs font-semibold tracking-[0.08em] text-[var(--site-accent)] uppercase">立即下载</p>
        <h2 className={`${IW_SECTION_HEADING_CLASS} mt-3 text-[var(--site-ink)]`}>下载 Interweave</h2>
      </div>

      {/* Platform download cards: featured current OS full-width (1 col) + remaining platforms (2 cols) */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        {orderedPlatforms.map(item => {
          const isDirectDownload = Boolean(item.directDownloadName)
          const isFeatured = item.highlighted
          const buttonStyleClass = isFeatured
            ? '[--wui-button-px:26px] [--wui-font-size:16px] font-medium'
            : '[--wui-button-px:20px] [--wui-font-size:15px] font-medium'
          return (
            <div
              key={item.id}
              className={`flex flex-col justify-between rounded-[32px] bg-[var(--site-bg-elevated)] ${
                isFeatured
                  ? 'gap-8 p-8 ring-1 ring-[var(--site-accent)]/35 sm:p-10 md:col-span-2 md:flex-row md:items-center md:gap-12 md:px-11 md:py-10'
                  : 'p-7 sm:p-8'
              }`}
            >
              <div
                className={`flex items-start justify-between gap-4 ${
                  isFeatured ? 'md:flex-row-reverse md:items-center md:justify-end md:gap-6' : ''
                }`}
              >
                <div>
                  <h3
                    className={`font-semibold tracking-[-0.02em] text-[var(--site-ink)] ${
                      isFeatured ? 'text-[30px] sm:text-[34px]' : 'text-[26px]'
                    }`}
                  >
                    {item.name}
                  </h3>
                  <p
                    className={`tabular-nums text-[var(--site-ink-secondary)] ${
                      isFeatured ? 'mt-2.5 text-[15px] sm:text-base' : 'mt-2 text-sm'
                    }`}
                  >
                    {item.detail}
                  </p>
                </div>
                <div
                  className={`flex shrink-0 items-center justify-center bg-white p-2 shadow-[0_2px_8px_rgb(0_0_0/0.05),0_1px_2px_rgb(0_0_0/0.03)] ring-1 ring-black/[0.04] dark:bg-[#232326] dark:shadow-[0_2px_10px_rgb(0_0_0/0.22)] dark:ring-white/[0.08] ${
                    isFeatured
                      ? 'h-16 w-16 rounded-[16px] sm:h-18 sm:w-18 sm:rounded-[18px]'
                      : 'h-12 w-12 rounded-[12px]'
                  }`}
                  aria-hidden="true"
                >
                  <img
                    src={logoSrc}
                    alt=""
                    width={44}
                    height={44}
                    loading="lazy"
                    decoding="async"
                    className={`object-contain ${isFeatured ? 'h-10 w-10 sm:h-11 sm:w-11' : 'h-[30px] w-[30px]'}`}
                  />
                </div>
              </div>

              <div className={isFeatured ? 'md:min-w-[330px] md:shrink-0' : 'mt-8'}>
                {isLoading ? (
                  <web-ui-button
                    full
                    disabled
                    variant={isFeatured ? 'primary' : 'secondary'}
                    size={isFeatured ? '48' : '44'}
                    aria-busy="true"
                    className={buttonStyleClass}
                  >
                    <span>{item.cta}</span>
                  </web-ui-button>
                ) : (
                  <a
                    href={item.href}
                    download={item.directDownloadName}
                    target={isDirectDownload ? undefined : '_blank'}
                    rel={isDirectDownload ? undefined : 'noopener noreferrer'}
                    aria-label={item.cta}
                    className={`${SITE_FOCUS_RING_CLASS} block w-full rounded-full no-underline`}
                  >
                    <web-ui-button
                      full
                      variant={isFeatured ? 'primary' : 'secondary'}
                      size={isFeatured ? '48' : '44'}
                      tabIndex={-1}
                      aria-hidden="true"
                      className={`[--wui-button-cursor:pointer] ${buttonStyleClass}`}
                    >
                      <span>{item.cta}</span>
                      {!isDirectDownload && (
                        <web-ui-icon slot="suffix" icon={lucideArrowUpRight} size={15} aria-hidden="true"></web-ui-icon>
                      )}
                    </web-ui-button>
                  </a>
                )}
                <p className="mt-3 text-center text-xs text-[var(--site-ink-muted)]">{item.minOs}</p>
              </div>
            </div>
          )
        })}
      </div>

      {/* Upcoming platforms (disabled / coming soon) */}
      <div className="mt-5 rounded-[32px] bg-[var(--site-bg-elevated)] p-6 sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--site-ink-secondary)]">更多平台</h3>
          <span className="text-xs text-[var(--site-ink-muted)]">移动端版本规划中，敬请期待</span>
        </div>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {upcomingPlatforms.map(item => (
            <web-ui-button
              key={item.id}
              full
              disabled
              variant="secondary"
              size="44"
              className="[--wui-button-px:20px] [--wui-font-size:15px] font-medium"
            >
              <span className="inline-flex items-center gap-1.5">
                <span>{item.name}</span>
                <span className="text-xs font-normal">· {item.status}</span>
              </span>
            </web-ui-button>
          ))}
        </div>
      </div>

      {/* Linux DEB installation & compatibility guidance */}
      <div
        role="note"
        aria-label="Linux 安装与版本要求"
        className="mt-5 rounded-[32px] bg-[var(--site-bg-elevated)] p-6 sm:p-7"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--site-ink)]">
            Linux (.deb) 安装与版本要求
          </h3>
          <span className="text-xs text-[var(--site-ink-muted)]">x86_64 · GTK4 + WebKitGTK 6.0</span>
        </div>
        <ul className="mt-4 space-y-2.5 px-1 text-sm leading-[1.6] text-[var(--site-ink-secondary)]">
          <li>
            <strong className="font-medium text-[var(--site-ink)]">适用系统：</strong>
            需要 Ubuntu 24.04 LTS+、Debian 13+ 或 Linux Mint 22+ 等自带 GTK4 与 WebKitGTK 6.0 的 x86_64 发行版；Ubuntu
            22.04、Debian 12 及更早版本暂不兼容。
          </li>
          <li>
            <strong className="font-medium text-[var(--site-ink)]">安装方式：</strong>
            下载后运行{' '}
            <code className="rounded bg-[var(--site-bg-subtle)] px-1.5 py-0.5 font-mono text-xs text-[var(--site-ink)]">
              sudo apt install ./interweave-*-linux-x64.deb
            </code>
            ，系统会自动补齐依赖并注册桌面图标（无未签名拦截弹窗）。
          </li>
          <li>
            <strong className="font-medium text-[var(--site-ink)]">可选依赖：</strong>
            安装系统 GStreamer 插件与{' '}
            <code className="rounded bg-[var(--site-bg-subtle)] px-1.5 py-0.5 font-mono text-xs text-[var(--site-ink)]">
              pdftoppm
            </code>{' '}
            可启用视频与 PDF 原生缩略图；未安装时会自动降级为静态图标。
          </li>
        </ul>
      </div>

      {/* Prominent unsigned-preview installation guidance for macOS & Windows (concentric: 32px = 12px + 20px) */}
      <div
        role="note"
        aria-label="首次安装系统拦截指引"
        className="mt-5 rounded-[32px] bg-[#f59e0b]/[0.07] p-5 dark:bg-[#f59e0b]/[0.09]"
      >
        <div className="flex items-start gap-3.5 px-2 pt-2 sm:px-3 sm:pt-3">
          <div
            className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#f59e0b]/15 text-[#b45309] dark:text-[#fbbf24]"
            aria-hidden="true"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
              <line x1="12" y1="8" x2="12" y2="12" />
              <line x1="12" y1="16" x2="12.01" y2="16" />
            </svg>
          </div>
          <div>
            <h3 className="text-[17px] font-semibold tracking-[-0.015em] text-[var(--site-ink)]">首次打开须知</h3>
            <p className="mt-1.5 text-sm leading-[1.6] text-[var(--site-ink-secondary)]">
              当前开源预览版暂未完成代码签名，macOS 与 Windows 首次打开时可能弹出系统安全提示。按下方步骤允许打开即可：
            </p>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="rounded-xl bg-[var(--site-bg-subtle)] p-5">
            <h4 className="text-[15px] font-semibold text-[var(--site-ink)]">macOS 放行步骤</h4>
            <ol className="mt-3 list-decimal space-y-2 pl-4 text-sm leading-[1.6] text-[var(--site-ink-secondary)]">
              <li>首次打开若提示「无法验证开发者」或「已阻止使用」，先点击「完成」或「好」。</li>
              <li>
                打开<strong className="font-medium text-[var(--site-ink)]">系统设置 → 隐私与安全性</strong>
                ，向下滚动到安全性区域。
              </li>
              <li>
                找到 Interweave 拦截记录，点击
                <strong className="font-medium text-[var(--site-ink)]">「仍要打开」</strong>
                并确认即可正常运行。
              </li>
            </ol>
          </div>

          <div className="rounded-xl bg-[var(--site-bg-subtle)] p-5">
            <h4 className="text-[15px] font-semibold text-[var(--site-ink)]">Windows 放行步骤</h4>
            <ol className="mt-3 list-decimal space-y-2 pl-4 text-sm leading-[1.6] text-[var(--site-ink-secondary)]">
              <li>首次运行时若弹出「Windows 已保护你的电脑」（SmartScreen）提示窗口，请勿关闭。</li>
              <li>
                点击弹窗文字下方的<strong className="font-medium text-[var(--site-ink)]">「更多信息」</strong>。
              </li>
              <li>
                点击底部出现的<strong className="font-medium text-[var(--site-ink)]">「仍要运行」</strong>
                即可启动。
              </li>
            </ol>
          </div>
        </div>

        <div className="mt-5 flex flex-col gap-3 border-t border-[var(--site-border)] px-2 pt-4 pb-1 text-sm text-[var(--site-ink-secondary)] sm:flex-row sm:items-center sm:justify-between sm:px-3">
          <p>完全开源，发布包提供 SHA-256 校验文件；其他 Linux 发行版也可自行构建。</p>

          <div className="flex shrink-0 flex-wrap items-center gap-5">
            {release?.checksumsAsset && (
              <a
                href={release.checksumsAsset.downloadUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={`${SITE_FOCUS_RING_CLASS} inline-flex items-center gap-1 rounded-md font-medium text-[var(--site-accent)] no-underline transition-opacity duration-150 hover:underline`}
              >
                <span>SHA-256 校验</span>
                <web-ui-icon icon={lucideArrowUpRight} size={14} aria-hidden="true"></web-ui-icon>
              </a>
            )}
            <a
              href={REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className={`${SITE_FOCUS_RING_CLASS} inline-flex items-center gap-1 rounded-md font-medium text-[var(--site-accent)] no-underline transition-opacity duration-150 hover:underline`}
            >
              <span>查看源码</span>
              <web-ui-icon icon={lucideArrowUpRight} size={14} aria-hidden="true"></web-ui-icon>
            </a>
            <a
              href={releasePageHref}
              target="_blank"
              rel="noopener noreferrer"
              className={`${SITE_FOCUS_RING_CLASS} inline-flex items-center gap-1 rounded-md font-medium text-[var(--site-accent)] no-underline transition-opacity duration-150 hover:underline`}
            >
              <span>全部历史版本</span>
              <web-ui-icon icon={lucideArrowUpRight} size={14} aria-hidden="true"></web-ui-icon>
            </a>
          </div>
        </div>
      </div>
    </section>
  )
}
