// cspell:words llms
import {
  buildCanonicalUrl,
  escapeHtmlText,
  normalizeSiteOrigin,
  resolveAbsoluteAssetUrl,
  type SeoStaticPagesOptions
} from '@greypan/monorepo-kit/vite'

const MCP_ENDPOINT = 'http://127.0.0.1:41935/mcp'

export const INTERWEAVE_SEO_TITLE = 'Interweave · 把散落的文件与灵感织成星图'
export const INTERWEAVE_SEO_DESCRIPTION =
  'Interweave 不是传统文件管理器，而是轻量、离线、隐私优先的私人灵感库。原件留在原地，用扁平标签、画廊、星图与本机 MCP 将本地文件与网页自然相连。'

export const INTERWEAVE_FAQ_ITEMS: readonly { readonly question: string; readonly answer: string }[] = [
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

export function createOfficialWebsiteSeoOptions(siteOrigin?: string, basePath = '/'): SeoStaticPagesOptions {
  const origin = normalizeSiteOrigin(siteOrigin)
  const normalizedBasePath = basePath.startsWith('/')
    ? basePath.endsWith('/')
      ? basePath
      : `${basePath}/`
    : `/${basePath.replace(/\/?$/, '/')}`
  const siblingPrefix = normalizedBasePath.replace(/[^/]+\/$/, '') || '/'
  const siblingUrl = (slug: string) => `${origin}${siblingPrefix}${slug}/`
  const siteBaseUrl = buildCanonicalUrl(origin, basePath, '')
  const interweaveUrl = buildCanonicalUrl(origin, basePath, '/interweave/')
  const ogImageUrl = resolveAbsoluteAssetUrl(origin, basePath, 'interweave/og-cover.png')
  const faqNoscriptList = INTERWEAVE_FAQ_ITEMS.map(
    item => `<dt>${escapeHtmlText(item.question)}</dt><dd>${escapeHtmlText(item.answer)}</dd>`
  ).join('')

  return {
    siteOrigin: origin,
    siteName: 'Interweave · GreyPan',
    defaultLocale: 'zh-CN',
    alternateLocale: 'en-US',
    ogImage: {
      path: 'interweave/og-cover.png',
      width: 1200,
      height: 630,
      alt: 'Interweave — Local-first files, connected knowledge & AI workflow'
    },
    rootRedirectTarget: '/interweave/',
    rootTitle: INTERWEAVE_SEO_TITLE,
    rootDescription: INTERWEAVE_SEO_DESCRIPTION,
    llmsSummary:
      'Interweave is a lightweight, local-first, offline, open-source personal knowledge & file workspace for macOS, Windows, and Linux. Keep files in place while weaving local assets and web links via flat tags, gallery view, interactive constellation graph, extensions, and local MCP server.',
    llmsHighlights: [
      'Local-first & offline-first: files stay in place on disk, zero cloud lock-in, zero telemetry.',
      'Cross-platform native desktop app: macOS 12.0+ (arm64 DMG), Windows 10+ (x64 EXE), Linux Ubuntu 24.04+/Debian 13+ (x64 DEB).',
      'Built-in local MCP server (http://127.0.0.1:41935/mcp) for ChatGPT, Claude Desktop, Cursor, and Codex.',
      'Open-source repository: https://github.com/pan-Z2l0aHVi/mono',
      `Interactive browser demo: ${siblingUrl('interweave-demo')}`
    ],
    routes: [
      {
        path: '/interweave/',
        title: INTERWEAVE_SEO_TITLE,
        description: INTERWEAVE_SEO_DESCRIPTION,
        ogType: 'website',
        changefreq: 'weekly',
        priority: 1.0,
        llmsSection: 'Products',
        jsonLd: {
          '@context': 'https://schema.org',
          '@graph': [
            {
              '@type': 'Organization',
              '@id': `${origin}/#organization`,
              name: 'GreyPan',
              url: `${origin}/`,
              sameAs: ['https://github.com/pan-Z2l0aHVi/mono']
            },
            {
              '@type': 'WebSite',
              '@id': `${siteBaseUrl}#website`,
              name: 'GreyPan Official Website',
              url: siteBaseUrl,
              inLanguage: ['zh-CN', 'en'],
              publisher: { '@id': `${origin}/#organization` }
            },
            {
              '@type': 'SoftwareApplication',
              '@id': `${interweaveUrl}#software`,
              name: 'Interweave',
              alternateName: 'Interweave 私人灵感库',
              applicationCategory: 'ProductivityApplication',
              operatingSystem: 'macOS 12.0+, Windows 10+, Linux (Ubuntu 24.04+ / Debian 13+)',
              description: INTERWEAVE_SEO_DESCRIPTION,
              url: interweaveUrl,
              downloadUrl: 'https://github.com/pan-Z2l0aHVi/mono/releases',
              screenshot: ogImageUrl,
              image: ogImageUrl,
              isAccessibleForFree: true,
              offers: {
                '@type': 'Offer',
                price: '0',
                priceCurrency: 'USD'
              },
              author: { '@id': `${origin}/#organization` },
              featureList: [
                '原件留在原地，零搬运、零复制、零数据锁定',
                '扁平标签、画廊视图与自动演化星图（Constellation Graph）',
                '完全离线运行，隐私数据始终保存在本地设备',
                '内置本机 MCP 服务（Model Context Protocol），无缝接入 ChatGPT / Claude / Cursor',
                '可扩展架构：纯文本/代码/富文本编辑器及未来扩展中心'
              ]
            },
            {
              '@type': 'FAQPage',
              '@id': `${interweaveUrl}#faq`,
              mainEntity: INTERWEAVE_FAQ_ITEMS.map(item => ({
                '@type': 'Question',
                name: item.question,
                acceptedAnswer: {
                  '@type': 'Answer',
                  text: item.answer
                }
              }))
            },
            {
              '@type': 'BreadcrumbList',
              itemListElement: [
                { '@type': 'ListItem', position: 1, name: 'GreyPan', item: `${origin}/` },
                { '@type': 'ListItem', position: 2, name: 'Interweave', item: interweaveUrl }
              ]
            }
          ]
        },
        noscriptHtml: `<main><h1>Interweave · 文件留在原地，灵感织成星图</h1><p>${escapeHtmlText(INTERWEAVE_SEO_DESCRIPTION)}</p><section><h2>核心特性</h2><ul><li>原件留在原地：只保存指向本地文件与网页的连结，不移动不复制原文件。</li><li>扁平标签、画廊与星图：按主题自然汇聚跨目录文件与网页灵感。</li><li>离线隐私优先：无需注册，不采集个人数据，支持 macOS、Windows 与 Linux。</li><li>本机 MCP 服务：接入 ChatGPT、Claude Desktop、Cursor 等 AI 助手自然语言整理资料库。</li></ul></section><section><h2>常见问题</h2><dl>${faqNoscriptList}</dl></section><nav aria-label="相关链接"><a href="${origin}/">GreyPan</a> · <a href="https://github.com/pan-Z2l0aHVi/mono">GitHub 开源仓库</a> · <a href="${siblingUrl('interweave-demo')}">在线交互演示</a> · <a href="${siblingUrl('dev-kit-demo')}">Dev Kit 文档</a> · <a href="${siblingUrl('vue-web-ui-demo')}">Web UI (Vue)</a> · <a href="${siblingUrl('react-web-ui-demo')}">Web UI (React)</a></nav></main>`
      }
    ]
  }
}
