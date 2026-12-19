import { RELEASES_FALLBACK_URL, formatFileSize, useLatestInterweaveRelease } from '../-utils/releases'

export function DownloadSection() {
  const { status, release, platform } = useLatestInterweaveRelease()

  const releasePageHref = release?.releaseUrl ?? RELEASES_FALLBACK_URL
  const macosSize = release?.macosAsset ? formatFileSize(release.macosAsset.sizeBytes) : ''
  const windowsSize = release?.windowsAsset ? formatFileSize(release.windowsAsset.sizeBytes) : ''
  const highlightMacos = platform !== 'windows'

  const platforms = [
    {
      id: 'macos',
      name: 'macOS',
      detail: macosSize ? `Apple Silicon (arm64) · DMG · ${macosSize}` : 'Apple Silicon (arm64) · DMG',
      href: release?.macosAsset?.downloadUrl ?? release?.releaseUrl ?? RELEASES_FALLBACK_URL,
      cta: release?.macosAsset ? `下载 macOS 版 (${release.version})` : '获取 macOS 版',
      highlighted: highlightMacos
    },
    {
      id: 'windows',
      name: 'Windows',
      detail: windowsSize ? `Windows x64 · EXE · ${windowsSize}` : 'Windows x64 · EXE',
      href: release?.windowsAsset?.downloadUrl ?? release?.releaseUrl ?? RELEASES_FALLBACK_URL,
      cta: release?.windowsAsset ? `下载 Windows 版 (${release.version})` : '获取 Windows 版',
      highlighted: !highlightMacos
    }
  ]

  return (
    <section id="download" className="scroll-mt-20 mx-auto max-w-[1160px] px-5 py-20 sm:px-8 sm:py-28">
      <div className="max-w-[60ch]">
        <h2 className="site-section-heading text-[var(--site-ink)]">带回你的桌面</h2>
        <p className="site-tabular mt-3 text-base text-[var(--site-ink-secondary)]">
          {status === 'ready' && release
            ? `最新版本 ${release.version}，免费开源。选择你的系统，几秒内即可开始使用。`
            : '免费开源，提供 macOS 与 Windows 原生安装包，也可前往 GitHub Releases 获取全部版本。'}
        </p>
      </div>

      <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-2">
        {platforms.map(item => (
          <div
            key={item.id}
            className={`flex flex-col justify-between rounded-[22px] border p-7 sm:p-8 ${
              item.highlighted
                ? 'border-[var(--site-accent)] bg-[var(--site-bg-elevated)]'
                : 'border-[var(--site-border)] bg-[var(--site-bg-elevated)]'
            }`}
          >
            <div>
              <h3 className="text-[22px] font-semibold text-[var(--site-ink)]">{item.name}</h3>
              <p className="site-tabular mt-2 text-sm text-[var(--site-ink-secondary)]">{item.detail}</p>
            </div>

            <div className="mt-7">
              <a
                href={item.href}
                target="_blank"
                rel="noopener noreferrer"
                className={`site-focus-ring inline-flex h-11 w-full items-center justify-center rounded-full px-5 text-sm font-medium no-underline transition-colors duration-150 ${
                  item.highlighted
                    ? 'bg-[var(--site-accent)] text-white hover:bg-[var(--site-accent-hover)]'
                    : 'border border-[var(--site-border-strong)] bg-[var(--site-bg-subtle)] text-[var(--site-ink)] hover:border-[var(--site-accent)]'
                }`}
              >
                {item.cta}
              </a>
            </div>
          </div>
        ))}
      </div>

      <div className="mt-8 flex flex-col gap-3 border-t border-[var(--site-border)] pt-6 text-sm text-[var(--site-ink-secondary)] sm:flex-row sm:items-center sm:justify-between">
        <p className="max-w-[65ch]">
          当前版本暂未附带商业代码签名。首次打开时，macOS 可右键选择「打开」，Windows 可在 SmartScreen
          中选择「仍要运行」；Linux 可由源码构建。
        </p>

        <div className="flex shrink-0 flex-wrap items-center gap-5">
          {release?.checksumsAsset && (
            <a
              href={release.checksumsAsset.downloadUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="site-focus-ring rounded-md font-medium text-[var(--site-ink)] underline decoration-[var(--site-border-strong)] underline-offset-4 transition-colors duration-150 hover:text-[var(--site-accent)]"
            >
              SHA-256 校验
            </a>
          )}
          <a
            href={releasePageHref}
            target="_blank"
            rel="noopener noreferrer"
            className="site-focus-ring rounded-md font-medium text-[var(--site-ink)] underline decoration-[var(--site-border-strong)] underline-offset-4 transition-colors duration-150 hover:text-[var(--site-accent)]"
          >
            {'全部历史版本'}
          </a>
        </div>
      </div>
    </section>
  )
}
