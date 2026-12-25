import { IW_SECTION_HEADING_CLASS } from '../-styles/classes'
// cspell:words webdav epub
export function RoadmapSection() {
  const tracks = [
    {
      id: 'formats',
      tag: '格式扩展',
      title: '更多专业格式与阅读器',
      description: '为深度阅读与创作格式提供原生级预览、批注与编辑能力，按需装配、各司其职。',
      items: ['PDF 深度阅读与批注', 'EPUB / 电子书', 'Markdown 笔记', 'Office 文档', '设计稿与 3D 预览'],
      icon: (
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H19a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6.5a1 1 0 0 1 0-5H20" />
          <path d="M8 7h6" />
          <path d="M8 11h8" />
        </svg>
      )
    },
    {
      id: 'sources',
      tag: '远端来源',
      title: '私有云与流媒体直连',
      description: '不止于本机硬盘。通过协议扩展直连私有存储与媒体库，不搬运文件即可同库检索与流畅播放。',
      items: ['WebDAV / SMB', 'NAS 私有云', 'S3 / 对象存储', '私有云流媒体播放'],
      icon: (
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z" />
        </svg>
      )
    },
    {
      id: 'feeds',
      tag: '订阅与生态',
      title: '信息订阅与开放生态',
      description: '将持续更新的订阅源与社区灵感汇入同一座星图，并向开发者开放标准扩展协议。',
      items: ['RSS / Atom 订阅', '播客与稍后阅读', '第三方扩展包', '自定义工作流'],
      icon: (
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M4 11a9 9 0 0 1 9 9" />
          <path d="M4 4a16 16 0 0 1 16 16" />
          <circle cx="5" cy="19" r="1" />
        </svg>
      )
    }
  ]

  return (
    <section id="roadmap" className="scroll-mt-20 mx-auto max-w-[1160px] px-5 py-24 sm:px-8 sm:py-36">
      <div className="max-w-[56ch]">
        <p className="text-xs font-semibold tracking-[0.08em] text-[var(--site-accent)] uppercase">开发计划</p>
        <h2 className={`${IW_SECTION_HEADING_CLASS} mt-3 text-[var(--site-ink)]`}>以扩展之名，向更广阔处生长</h2>
        <p className="mt-5 text-[18px] leading-[1.75] text-[var(--site-ink-secondary)] sm:text-[20px] sm:leading-[1.7]">
          更多专业格式、远端来源与内容订阅，都将以独立扩展的形式按需接入——核心始终轻快如初。
        </p>
      </div>

      <div className="mt-14 grid grid-cols-1 gap-6 lg:grid-cols-3">
        {tracks.map(track => (
          <article
            key={track.id}
            className="flex flex-col justify-between rounded-[32px] bg-[var(--site-bg-elevated)] p-8 sm:p-9"
          >
            <div>
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[var(--site-accent-soft)] text-[var(--site-accent)]">
                    {track.icon}
                  </span>
                  <span className="text-xs font-medium text-[var(--site-ink-muted)]">{track.tag}</span>
                </div>
                <span className="shrink-0 whitespace-nowrap rounded-full bg-[var(--site-bg-subtle)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--site-ink-muted)] ring-1 ring-[var(--site-border)]">
                  规划中
                </span>
              </div>

              <h3
                id={`roadmap-track-${track.id}`}
                className="mt-6 text-[20px] font-semibold leading-[1.3] tracking-[-0.02em] text-[var(--site-ink)] sm:text-[22px]"
              >
                {track.title}
              </h3>
              <p className="mt-3.5 text-[15px] leading-[1.8] text-[var(--site-ink-secondary)]">{track.description}</p>
            </div>

            <ul className="mt-8 flex list-none flex-wrap gap-2 p-0" aria-labelledby={`roadmap-track-${track.id}`}>
              {track.items.map(item => (
                <li
                  key={item}
                  className="rounded-full bg-[var(--site-bg-subtle)] px-3 py-1 text-xs font-medium text-[var(--site-ink-secondary)] ring-1 ring-[var(--site-border)]"
                >
                  {item}
                </li>
              ))}
            </ul>
          </article>
        ))}
      </div>

      <p className="mt-8 text-xs leading-[1.7] text-[var(--site-ink-muted)]">
        以上方向将随版本迭代通过扩展中心陆续交付，均遵循按需启停并清晰标注离线或联网边界。
      </p>
    </section>
  )
}
