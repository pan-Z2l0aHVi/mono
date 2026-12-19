import { lucideChevronDown } from '@greypan/web-ui/icons'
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
      answer: `支持。在应用内进入「设置 → 通用」，打开「启用 MCP 服务」开关即可在本机启动 Streamable HTTP 服务（默认端口 38415，支持自定义）。最简单的方式是直接对 ChatGPT、Claude Desktop、Cursor、OpenCode 等任意支持 MCP 的 Agent 说「帮我接入 Interweave MCP，地址是 ${MCP_ENDPOINT}」，也可手动将该地址填入客户端的 MCP 配置中。`
    },
    {
      question: '接入 MCP 后，可以让 AI Agent 帮我做什么？',
      answer:
        '你可以直接用自然语言指挥 Agent 管理整个资源库。常见场景包括：一句话批量为未整理的资源补充语义标签；随时重命名、合并重复标签或清理废弃标签；按主题、类型或模糊记忆自然语言筛选出目标资源，并顺着标签星图挖出相关收藏；甚至把整批网页链接与本地目录交给它导入归类，找到后直接打开、在文件管理器中定位，或设为桌面壁纸。从日常整理、目录同步到应用偏好，全套能力均已向 MCP 开放——你大可以把整个 Interweave 交给 Agent 全权打理，用对话替代层层点选。'
    },
    {
      question: '硬盘里已有大量文件，需要一个个手动拖进来吗？',
      answer:
        '不需要。除了支持批量拖入文件，你还可以按需绑定本地同步目录：Interweave 会在启动、唤醒与运行期间自动单向增量收录新文件，并支持配置排除规则。原文件仍留在原位，绝不私自修改或删除。'
    }
  ]

  return (
    <section id="faq" className="scroll-mt-20 mx-auto max-w-[920px] px-5 py-24 sm:px-8 sm:py-32">
      <h2 className="iw-section-heading text-[var(--site-ink)]">你可能想了解</h2>

      <div className="mt-10 divide-y divide-[var(--site-border)] border-y border-[var(--site-border)]">
        {items.map((item, index) => {
          const isOpen = openIndex === index
          return (
            <web-ui-collapse
              key={item.question}
              className="block py-4"
              open={isOpen}
              onopen-change={event => {
                if (event.target !== event.currentTarget) return
                setOpenIndex(event.detail.open ? index : null)
              }}
            >
              <web-ui-button
                full
                variant="ghost"
                className="[--wui-button-cursor:pointer] [--wui-font-size:17px] [&::part(button)]:h-auto [&::part(button)]:justify-between [&::part(button)]:gap-4 [&::part(button)]:rounded-xl [&::part(button)]:px-2 [&::part(button)]:py-2.5 [&::part(button)]:text-left [&::part(button)]:whitespace-normal"
              >
                <span className="text-[17px] font-semibold leading-[1.45] tracking-[-0.015em] text-[var(--site-ink)]">
                  {item.question}
                </span>
                <web-ui-icon
                  slot="suffix"
                  icon={lucideChevronDown}
                  size={18}
                  aria-hidden="true"
                  className={`shrink-0 text-[var(--site-ink-muted)] transition-transform duration-150 ${
                    isOpen ? 'rotate-180' : ''
                  }`}
                ></web-ui-icon>
              </web-ui-button>

              <div slot="content">
                <div className="py-2 pr-8 pl-2 text-[15px] leading-[1.65] text-[var(--site-ink-secondary)]">
                  {item.answer}
                </div>
              </div>
            </web-ui-collapse>
          )
        })}
      </div>
    </section>
  )
}
