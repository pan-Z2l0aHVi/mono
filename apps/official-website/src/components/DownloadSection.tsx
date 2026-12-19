import { RELEASES_FALLBACK_URL, formatFileSize, useLatestInterweaveRelease } from '@/utils/releases'

export function DownloadSection() {
  const { status, release, platform } = useLatestInterweaveRelease()

  const macosHref = release?.macosAsset?.downloadUrl ?? release?.releaseUrl ?? RELEASES_FALLBACK_URL
  const windowsHref = release?.windowsAsset?.downloadUrl ?? release?.releaseUrl ?? RELEASES_FALLBACK_URL
  const releasePageHref = release?.releaseUrl ?? RELEASES_FALLBACK_URL

  const macosSize = release?.macosAsset ? formatFileSize(release.macosAsset.sizeBytes) : ''
  const windowsSize = release?.windowsAsset ? formatFileSize(release.windowsAsset.sizeBytes) : ''
  const highlightMacos = platform !== 'windows'

  return (
    <section id="download" className="scroll-mt-20 mx-auto max-w-[1160px] px-5 py-20 sm:px-8 sm:py-28">
      <div className="max-w-[62ch]">
        <h2 className="site-section-heading text-[var(--site-ink)]">下载 Interweave 桌面版</h2>
        <p className="site-tabular mt-3 text-base text-[var(--site-ink-secondary)]">
          {status === 'ready' && release
            ? `当前最新版本 ${release.version}，免费开源。选择你的操作系统直接获取安装包。`
            : '免费开源，提供 macOS 与 Windows 原生安装包，也可前往 GitHub Releases 查看全部版本。'}
        </p>
      </div>

      <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-2">
        <div
          className={`flex flex-col justify-between rounded-[22px] border p-7 sm:p-8 ${
            highlightMacos
              ? 'border-[var(--site-accent)] bg-[var(--site-bg-elevated)]'
              : 'border-[var(--site-border)] bg-[var(--site-bg-elevated)]'
          }`}
        >
          <div>
            <h3 className="text-[22px] font-semibold text-[var(--site-ink)]">macOS</h3>
            <p className="site-tabular mt-2 text-sm text-[var(--site-ink-secondary)]">
              {macosSize ? `Apple Silicon (arm64) · DMG 安装包 · ${macosSize}` : 'Apple Silicon (arm64) · DMG 安装包'}
            </p>
          </div>

          <div className="mt-7">
            <a
              href={macosHref}
              target="_blank"
              rel="noopener noreferrer"
              className={`site-focus-ring inline-flex h-11 w-full items-center justify-center rounded-full px-5 text-sm font-medium no-underline transition-colors duration-150 ${
                highlightMacos
                  ? 'bg-[var(--site-accent)] text-white hover:bg-[var(--site-accent-hover)]'
                  : 'border border-[var(--site-border-strong)] bg-[var(--site-bg-subtle)] text-[var(--site-ink)] hover:border-[var(--site-accent)]'
              }`}
            >
              {release?.macosAsset ? `下载 macOS 版 (${release.version})` : '前往 GitHub 下载 macOS 版'}
            </a>
          </div>
        </div>

        <div
          className={`flex flex-col justify-between rounded-[22px] border p-7 sm:p-8 ${
            !highlightMacos
              ? 'border-[var(--site-accent)] bg-[var(--site-bg-elevated)]'
              : 'border-[var(--site-border)] bg-[var(--site-bg-elevated)]'
          }`}
        >
          <div>
            <h3 className="text-[22px] font-semibold text-[var(--site-ink)]">Windows</h3>
            <p className="site-tabular mt-2 text-sm text-[var(--site-ink-secondary)]">
              {windowsSize ? `Windows x64 · EXE 可执行程序 · ${windowsSize}` : 'Windows x64 · EXE 可执行程序'}
            </p>
          </div>

          <div className="mt-7">
            <a
              href={windowsHref}
              target="_blank"
              rel="noopener noreferrer"
              className={`site-focus-ring inline-flex h-11 w-full items-center justify-center rounded-full px-5 text-sm font-medium no-underline transition-colors duration-150 ${
                !highlightMacos
                  ? 'bg-[var(--site-accent)] text-white hover:bg-[var(--site-accent-hover)]'
                  : 'border border-[var(--site-border-strong)] bg-[var(--site-bg-subtle)] text-[var(--site-ink)] hover:border-[var(--site-accent)]'
              }`}
            >
              {release?.windowsAsset ? `下载 Windows 版 (${release.version})` : '前往 GitHub 下载 Windows 版'}
            </a>
          </div>
        </div>
      </div>

      <div className="mt-8 flex flex-col gap-3 border-t border-[var(--site-border)] pt-6 text-sm text-[var(--site-ink-secondary)] sm:flex-row sm:items-center sm:justify-between">
        <p className="max-w-[65ch]">
          当前发布版尚未经过商业代码签名。首次打开时，macOS 可通过右键选择「打开」或在系统隐私设置中放行，Windows 可在
          SmartScreen 提示中选择「仍要运行」。Linux 用户可从源码构建原生包。
        </p>

        <div className="flex shrink-0 flex-wrap items-center gap-5">
          {release?.checksumsAsset && (
            <a
              href={release.checksumsAsset.downloadUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="site-focus-ring rounded-md font-medium text-[var(--site-ink)] underline decoration-[var(--site-border-strong)] underline-offset-4 transition-colors duration-150 hover:text-[var(--site-accent)]"
            >
              SHA-256 校验文件
            </a>
          )}
          <a
            href={releasePageHref}
            target="_blank"
            rel="noopener noreferrer"
            className="site-focus-ring rounded-md font-medium text-[var(--site-ink)] underline decoration-[var(--site-border-strong)] underline-offset-4 transition-colors duration-150 hover:text-[var(--site-accent)]"
          >
            {'查看全部历史版本'}
          </a>
        </div>
      </div>
    </section>
  )
}
