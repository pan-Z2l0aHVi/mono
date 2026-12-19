import { useState } from 'react'

export function FaqSection() {
  const [openIndex, setOpenIndex] = useState<number | null>(0)

  const items = [
    {
      question: '把文件加入 Interweave 后，会复制或移动我的原文件吗？',
      answer:
        '不会。Interweave 只保存指向原文件或网页的引用记录，从不复制、移动、重命名或删除你的原始文件。即使你在 Interweave 中删除某条资源，硬盘上的文件也丝毫不受影响。'
    },
    {
      question: '如果我在系统访达或资源管理器里改名、移动了文件怎么办？',
      answer:
        '当 Interweave 处于运行状态时，内置的文件监听会自动静默跟随该文件的移动或重命名。如果文件是在应用退出期间被移动或删除的，该来源会标记为已失效，你可以在需要时主动扫描并确认找回。'
    },
    {
      question: 'Interweave 支持云同步或账号登录吗？',
      answer:
        '不支持，这是刻意保持的产品边界。Interweave 定位为本地优先的个人桌面工具，无需注册账号，也没有后台云同步或数据上报，你的所有索引数据都由你自己掌控。'
    },
    {
      question: '宇宙星图（Map）需要手动连线或排版吗？',
      answer:
        '不需要。星图视图完全根据资源之间的共享语义标签自动计算生成，你可以直接缩放、平移、按主题聚类探索，快速发现跨主题的桥接资源与长期孤立的收藏。'
    },
    {
      question: '网页上的在线演示和桌面版有什么区别？',
      answer:
        '在线演示保留了完整的界面与交互体验，使用内置精选示例数据在浏览器内存中运行，方便零安装体验。下载桌面版后，即可管理你真实的本地文件、网页来源与本地同步文件夹。'
    }
  ]

  return (
    <section id="faq" className="scroll-mt-20 mx-auto max-w-[920px] px-5 py-20 sm:px-8 sm:py-28">
      <h2 className="site-section-heading text-[var(--site-ink)]">常见问题</h2>

      <div className="mt-8 divide-y divide-[var(--site-border)] border-y border-[var(--site-border)]">
        {items.map((item, index) => {
          const isOpen = openIndex === index
          const panelId = `faq-panel-${index}`
          return (
            <div key={panelId} className="py-5">
              <button
                type="button"
                aria-expanded={isOpen}
                aria-controls={panelId}
                onClick={() => setOpenIndex(isOpen ? null : index)}
                className="site-focus-ring flex w-full items-center justify-between gap-4 rounded-lg py-1 text-left text-base font-semibold text-[var(--site-ink)] transition-colors duration-150 hover:text-[var(--site-accent)]"
              >
                <span>{item.question}</span>
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                  className={`shrink-0 text-[var(--site-ink-muted)] transition-transform duration-200 ${
                    isOpen ? 'rotate-180' : 'rotate-0'
                  }`}
                >
                  <polyline points="6 9 12 15 18 9" />
                </svg>
              </button>

              {isOpen && (
                <div id={panelId} className="mt-3 pr-8 text-base text-[var(--site-ink-secondary)]">
                  {item.answer}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}
