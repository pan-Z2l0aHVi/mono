import { useState } from 'react'

import { MCP_ENDPOINT } from '../-utils/constants'

export function FaqSection() {
  const [openIndex, setOpenIndex] = useState<number | null>(0)

  const items = [
    {
      question: '加入 Interweave 会移动或复制我的原文件吗？',
      answer:
        '完全不会。Interweave 只保存指向原文件与网页的引用，从不搬运、复制或删除硬盘上的任何内容。哪怕移除一条资源，原文件依然安然留在原地。'
    },
    {
      question: '在访达或资源管理器里改名、移动了文件会断链吗？',
      answer:
        '应用运行时，内置监听会自动静默跟随文件的新位置与新名称。如果在退出期间发生变动，该来源会标记为失效，随时可主动扫描并确认找回。'
    },
    {
      question: '需要注册账号或开启云同步吗？',
      answer:
        '不需要，也没有云端服务器。Interweave 是一款纯粹的本地桌面软件，你的收藏、备注与路径始终只留在自己的设备里。'
    },
    {
      question: '宇宙星图需要自己手动连线排版吗？',
      answer:
        '不需要。星图完全由资源之间共享的语义标签实时演化而成，缩放漫游即可发现聚类的主题、跨界桥接与久未重逢的灵感。'
    },
    {
      question: '支持接入 AI Agent 吗？如何开启 MCP 服务？',
      answer: `支持。在应用内进入「设置 → 通用」，打开「启用 MCP 服务」开关即可在本机启动 Streamable HTTP 服务（默认地址 ${MCP_ENDPOINT}，支持自定义端口）。最简单的方式是直接对 ChatGPT、Claude Desktop、Cursor、OpenCode 等任意支持 MCP 的 Agent 说「接入 interweave mcp」，也可手动将该地址填入客户端的 MCP 配置中。`
    },
    {
      question: '网页体验版与桌面版有什么不同？',
      answer:
        '网页版完整呈现了桌面端的界面与交互，使用内置精选示例运行在浏览器内存中，方便零门槛上手。下载桌面版即可管理你真实的本地文件与网页收藏。'
    }
  ]

  return (
    <section id="faq" className="scroll-mt-20 mx-auto max-w-[920px] px-5 py-24 sm:px-8 sm:py-32">
      <h2 className="iw-section-heading text-[var(--site-ink)]">你可能想了解</h2>

      <div className="mt-10 divide-y divide-[var(--site-border)] border-y border-[var(--site-border)]">
        {items.map((item, index) => {
          const isOpen = openIndex === index
          const panelId = `faq-panel-${index}`
          return (
            <div key={panelId} className="py-6">
              <button
                type="button"
                aria-expanded={isOpen}
                aria-controls={panelId}
                onClick={() => setOpenIndex(isOpen ? null : index)}
                className="site-focus-ring flex w-full items-center justify-between gap-4 rounded-lg py-0.5 text-left text-[17px] font-semibold tracking-[-0.015em] text-[var(--site-ink)] transition-colors duration-150 hover:text-[var(--site-accent)]"
              >
                <span>{item.question}</span>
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
                  className={`shrink-0 text-[var(--site-ink-muted)] transition-transform duration-200 ${
                    isOpen ? 'rotate-180' : 'rotate-0'
                  }`}
                >
                  <polyline points="6 9 12 15 18 9" />
                </svg>
              </button>

              {isOpen && (
                <div id={panelId} className="mt-3.5 pr-8 text-[15px] leading-[1.65] text-[var(--site-ink-secondary)]">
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
