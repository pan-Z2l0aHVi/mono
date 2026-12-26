import { lucideCheck, lucideChevronDown, lucideCircleAlert, lucideLink } from '@greypan/icons/lucide'
import type { WebUiCollapse } from '@greypan/web-ui'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

import { isReducedMotionPreferred } from '@/utils/reduced-motion'

import { IW_SECTION_HEADING_CLASS } from '../-styles/classes'
import { buildFaqShareUrl, copyTextToClipboard, getFaqAnchorId, parseFaqHash } from '../-utils/faq-link'

const MCP_ENDPOINT = /* @wc-ignore */ 'http://127.0.0.1:38415/mcp'
export const COPY_FEEDBACK_RESET_MS = 2000
const FAQ_COUNT = 10

type CopyFeedbackStatus = 'copied' | 'failed'

export function FaqSection() {
  const [accordion, setAccordion] = useState<{ index: number | null; seq: number }>(() => ({
    index: typeof window === 'undefined' ? 0 : (parseFaqHash(window.location.hash, FAQ_COUNT) ?? 0),
    seq: 0
  }))
  const [copyState, setCopyState] = useState<{ index: number; status: CopyFeedbackStatus } | null>(null)
  const collapseRefs = useRef<(WebUiCollapse | null)[]>([])
  const copyTimerRef = useRef<number | null>(null)
  const copyRunIdRef = useRef(0)
  const scrollFrameRef = useRef<number | null>(null)

  const clearCopyTimer = useCallback(() => {
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current)
      copyTimerRef.current = null
    }
  }, [])

  const scrollToFaqAnchor = useCallback((anchorId: string) => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return
    if (scrollFrameRef.current !== null) {
      window.cancelAnimationFrame(scrollFrameRef.current)
      scrollFrameRef.current = null
    }
    scrollFrameRef.current = window.requestAnimationFrame(() => {
      scrollFrameRef.current = null
      const el = document.getElementById(anchorId)
      if (!el || typeof el.scrollIntoView !== 'function') return
      el.scrollIntoView({
        behavior: isReducedMotionPreferred(el) ? 'auto' : 'smooth',
        block: 'start'
      })
    })
  }, [])

  useLayoutEffect(() => {
    for (let i = 0; i < collapseRefs.current.length; i++) {
      const el = collapseRefs.current[i]
      const expected = accordion.index === i
      if (el && el.open !== expected) el.open = expected
    }
  }, [accordion])

  useEffect(() => {
    const initialMatch = parseFaqHash(window.location.hash, FAQ_COUNT)
    if (initialMatch !== null) {
      scrollToFaqAnchor(getFaqAnchorId(initialMatch))
    }

    const handleHashChange = () => {
      const matched = parseFaqHash(window.location.hash, FAQ_COUNT)
      if (matched === null) return
      setAccordion(prev => ({ index: matched, seq: prev.seq + 1 }))
      scrollToFaqAnchor(getFaqAnchorId(matched))
    }

    window.addEventListener('hashchange', handleHashChange)
    return () => {
      window.removeEventListener('hashchange', handleHashChange)
      copyRunIdRef.current += 1
      clearCopyTimer()
      if (scrollFrameRef.current !== null) {
        window.cancelAnimationFrame(scrollFrameRef.current)
        scrollFrameRef.current = null
      }
    }
  }, [clearCopyTimer, scrollToFaqAnchor])

  const handleCopyLink = useCallback(
    async (index: number) => {
      const runId = ++copyRunIdRef.current
      clearCopyTimer()
      const anchorId = getFaqAnchorId(index)
      const shareUrl = buildFaqShareUrl(window.location.href, anchorId)

      let status: CopyFeedbackStatus = 'copied'
      try {
        await copyTextToClipboard(shareUrl)
      } catch {
        status = 'failed'
      }

      if (copyRunIdRef.current !== runId) return
      setCopyState({ index, status })
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null
        if (copyRunIdRef.current !== runId) return
        setCopyState(null)
      }, COPY_FEEDBACK_RESET_MS)
    },
    [clearCopyTimer]
  )

  const items = [
    {
      question: 'Interweave 和访达或文件资源管理器有什么不同？',
      answer:
        'Interweave 不是传统文件管理器，也不会替代访达或文件资源管理器。系统目录负责安放文件的物理位置，每个文件只能待在一个文件夹里；Interweave 则在此之上用标签与星图建立关联，把散落各处的本地文件与网页灵感按主题自然汇聚。'
    },
    {
      question: '加入 Interweave 会移动或复制原文件吗？',
      answer: '不会。Interweave 只保存指向原文件与网页的连结，从不搬运、复制或删除硬盘上的任何内容。'
    },
    {
      question: '修改内容、改名或移动文件位置，会导致丢失或断链吗？',
      answer:
        '编辑原文件会即时生效，不会丢失记录。应用运行时改名或移动目录，监听会自动静默跟随；若在退出期间变动，对应条目会先标为已失效，之后随时可主动扫描并确认找回。'
    },
    {
      question: '支持完全离线使用吗？隐私安全如何保障？',
      answer:
        '完全离线可用，打开即用、无需注册账号。所有索引、备注与标签始终保存在你的设备本地，不追踪、不采集个人数据，资料库由你全权掌控。'
    },
    {
      question: '支持纯键盘操作、触控屏或窄窗分屏吗？',
      answer:
        '都支持。窗口可平滑缩至 400 × 600 贴边分屏；浏览、检索与打标全程支持纯键盘操作与常用快捷键；同时也针对触控屏优化了滑动浏览与图片预览双指缩放手势。'
    },
    {
      question: '星图需要自己手动连线排版吗？',
      answer: '不需要。星图会随资源间共享的标签自动演化，缩放漫游即可发现主题聚类与跨界灵感。'
    },
    {
      question: '硬盘里已有大量文件，需要逐个拖入吗？',
      answer:
        '不需要。除批量拖入外，还可按需绑定本地同步目录，自动单向增量收录新文件并自定义排除规则，原文件始终留在原地。'
    },
    {
      question: '如何接入 AI 助手（MCP 服务）？',
      answer: `在「设置 → 通用」打开「启用 MCP 服务」（默认仅监听本机 ${MCP_ENDPOINT}），然后直接对 ChatGPT、Claude Desktop、Cursor 等任意支持 MCP 的助手说「帮我接入 Interweave MCP，地址是 ${MCP_ENDPOINT}」即可。`
    },
    {
      question: '接入 MCP 后，AI 助手能帮我做什么？',
      answer:
        '你可以直接用自然语言让 AI 批量补充与整理标签、按模糊记忆检索资料、探索星图关联，或批量导入网页与本地目录，用对话替代层层点选。'
    },
    {
      question: '扩展中心能做什么？未来会支持 PDF、电子书或私有云吗？',
      answer:
        '扩展中心用于按需装配专项格式能力与外部来源，目前内置纯文本编辑扩展。后续将以独立扩展的形式逐步支持 PDF 批注、EPUB 电子书、Office 文档，以及 WebDAV / SMB 私有云直连播放与 RSS 订阅，让你只开启所需功能、保持核心轻盈。'
    }
  ]

  const statusMessage =
    copyState === null
      ? ''
      : copyState.status === 'copied'
        ? `已复制第 ${copyState.index + 1} 题链接`
        : `复制第 ${copyState.index + 1} 题链接失败，请手动复制地址栏链接`

  return (
    <section id="faq" className="scroll-mt-20 mx-auto max-w-[820px] px-5 py-24 sm:px-8 sm:py-36">
      <div>
        <p className="text-xs font-semibold tracking-[0.08em] text-[var(--site-accent)] uppercase">常见问题</p>
        <h2 className={`${IW_SECTION_HEADING_CLASS} mt-3 text-[var(--site-ink)]`}>你可能想了解</h2>
      </div>

      <span role="status" aria-live="polite" className="sr-only">
        {statusMessage}
      </span>

      <div className="mt-12 divide-y divide-[var(--site-border)] border-y border-[var(--site-border)]">
        {items.map((item, index) => {
          const isOpen = accordion.index === index
          const anchorId = getFaqAnchorId(index)
          const itemCopyStatus = copyState?.index === index ? copyState.status : null
          const copyIcon =
            itemCopyStatus === 'copied' ? lucideCheck : itemCopyStatus === 'failed' ? lucideCircleAlert : lucideLink
          return (
            <div key={anchorId} id={anchorId} className="flex scroll-mt-24 items-start gap-2 py-4">
              <web-ui-collapse
                ref={el => {
                  collapseRefs.current[index] = el
                }}
                className="block min-w-0 flex-1"
                open={isOpen}
                onopen-change={event => {
                  if (event.target !== event.currentTarget) return
                  setAccordion(prev => ({ index: event.detail.open ? index : null, seq: prev.seq + 1 }))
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
                  <div className="py-3 pr-8 pl-2 text-[15px] leading-[1.85] text-[var(--site-ink-secondary)]">
                    {item.answer}
                  </div>
                </div>
              </web-ui-collapse>

              <div className="shrink-0 pt-1">
                <web-ui-button
                  icon
                  variant="ghost"
                  data-faq-copy-index={index + 1}
                  aria-label={`复制第 ${index + 1} 题链接`}
                  className="[--wui-button-cursor:pointer] text-[var(--site-ink-muted)] hover:text-[var(--site-ink)]"
                  onClick={() => void handleCopyLink(index)}
                >
                  <web-ui-icon
                    icon={copyIcon}
                    size={16}
                    aria-hidden="true"
                    className={
                      itemCopyStatus === 'copied'
                        ? 'text-[var(--site-accent)]'
                        : itemCopyStatus === 'failed'
                          ? 'text-red-600 dark:text-red-400'
                          : undefined
                    }
                  ></web-ui-icon>
                </web-ui-button>
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}
