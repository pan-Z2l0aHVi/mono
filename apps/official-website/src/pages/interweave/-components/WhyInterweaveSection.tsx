export function WhyInterweaveSection() {
  const painPointComparisons = [
    {
      id: 'single-folder',
      badge: '痛点 01',
      title: '一个文件只能放进一个文件夹',
      painLabel: '文件管理器的局限',
      pain: '树状目录强迫你做单选题——一份资料同时属于多个主题或项目时，要么反复复制占空间，要么埋进深层子目录再也想不起放哪。',
      solutionLabel: 'Interweave 的解法',
      solution:
        '用扁平语义标签打破单一归属。一份资源可自由贴上多个标签，同名自动复用，跨项目关联实时聚合成可探索的星图。'
    },
    {
      id: 'fragmented-sources',
      badge: '痛点 02',
      title: '本地文件与网页灵感各自为政',
      painLabel: '文件管理器的局限',
      pain: '硬盘里的图片、音视频和文档躺在访达或资源管理器，收藏的文章、参考网页与在线文档散落在浏览器书签，同一主题的资料被迫拆成两半。',
      solutionLabel: 'Interweave 的解法',
      solution: '本地文件与网页链接同库收纳、统一打标检索。无论资料在硬盘还是网页，都能沿着同一条语义线索一网打尽。'
    },
    {
      id: 'lock-in-dilemma',
      badge: '痛点 03',
      title: '原生目录缺上下文，封闭软件又怕锁死',
      painLabel: '文件管理器的局限',
      pain: '仅靠路径与文件名难以记录备注与跨界联想；而不少素材库会把文件复制进私有黑盒目录，一旦换工具迁移成本极高。',
      solutionLabel: 'Interweave 的解法',
      solution: '只连结、不接管。原文件始终留在原地，不复制不改名；运行期间自动跟随移动与重命名，随时离开也零锁定。'
    }
  ]

  return (
    <section id="why" className="scroll-mt-20 mx-auto max-w-[1160px] px-5 py-20 sm:px-8 sm:py-28">
      <div className="max-w-[66ch]">
        <span className="inline-flex items-center rounded-full bg-[var(--site-accent-soft)] px-3 py-1 text-xs font-medium text-[var(--site-accent)]">
          Interweave 是什么
        </span>
        <h2 className="iw-section-heading mt-4 text-[var(--site-ink)]">不是文件管理器壳，而是统一文件与链接的抽象层</h2>
        <p className="mt-4 text-[17px] leading-[1.6] text-[var(--site-ink-secondary)] sm:text-[19px] sm:leading-[1.55]">
          访达与文件资源管理器负责「文件存在哪里」，Interweave
          负责「资料之间如何关联、下次怎么一秒找回」。它不是套在系统目录外的另一层壳，也不搬运原文件，而是叠在本地文件与网页链接之上的轻量语义抽象层。
        </p>
      </div>

      <div className="mt-12 grid grid-cols-1 gap-5 lg:grid-cols-3">
        {painPointComparisons.map(item => (
          <article
            key={item.id}
            className="flex flex-col justify-between rounded-[32px] bg-[var(--site-bg-elevated)] p-5"
          >
            <div className="px-2 pt-2 sm:px-3 sm:pt-3">
              <span className="text-xs font-medium tracking-[0.04em] text-[var(--site-ink-muted)]">{item.badge}</span>
              <h3 className="mt-2 text-[20px] font-semibold leading-[1.3] tracking-[-0.02em] text-[var(--site-ink)] sm:text-[22px]">
                {item.title}
              </h3>
            </div>

            <div className="mt-6 flex flex-1 flex-col gap-3">
              <div className="rounded-xl bg-[var(--site-bg-subtle)] p-4">
                <p className="text-xs font-medium text-[var(--site-ink-muted)]">{item.painLabel}</p>
                <p className="mt-1.5 text-sm leading-[1.6] text-[var(--site-ink-secondary)]">{item.pain}</p>
              </div>

              <div className="flex-1 rounded-xl bg-[var(--site-accent-soft)]/70 p-4 ring-1 ring-[var(--site-accent)]/15">
                <p className="text-xs font-medium text-[var(--site-accent)]">{item.solutionLabel}</p>
                <p className="mt-1.5 text-sm leading-[1.6] text-[var(--site-ink)]">{item.solution}</p>
              </div>
            </div>
          </article>
        ))}
      </div>
    </section>
  )
}
