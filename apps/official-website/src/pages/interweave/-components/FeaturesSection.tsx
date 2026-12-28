// cspell:words doubao qianwen qwenwork
import { interweaveAssetUrl, interweaveImageUrl } from '@/utils/media'

import { IW_SECTION_HEADING_CLASS, SITE_FOCUS_RING_CLASS } from '../-styles/classes'
import { useElementParallax } from '../-utils/use-scroll-motion'

const MCP_ENDPOINT = /* @wc-ignore */ 'http://127.0.0.1:38415/mcp'
const MCP_CONFIG_SNIPPET = /* @wc-ignore */ `{
  "mcpServers": {
    "interweave": {
      "url": "${MCP_ENDPOINT}"
    }
  }
}`

const AGENT_BADGES = [
  {
    id: 'chatgpt',
    name: /* @wc-ignore */ 'ChatGPT',
    url: 'https://chatgpt.com/',
    icon: (
      <img
        src={interweaveAssetUrl('chatgpt.svg')}
        alt=""
        width={16}
        height={16}
        loading="lazy"
        decoding="async"
        className="h-4 w-4 object-contain"
        aria-hidden="true"
      />
    )
  },
  {
    id: 'claude',
    name: /* @wc-ignore */ 'Claude Desktop',
    url: 'https://claude.ai/download',
    icon: (
      <img
        src={interweaveAssetUrl('claude.svg')}
        alt=""
        width={16}
        height={16}
        loading="lazy"
        decoding="async"
        className="h-4 w-4 object-contain"
        aria-hidden="true"
      />
    )
  },
  {
    id: 'cursor',
    name: /* @wc-ignore */ 'Cursor',
    url: 'https://cursor.com/',
    icon: (
      <img
        src={interweaveAssetUrl('cursor.svg')}
        alt=""
        width={16}
        height={16}
        loading="lazy"
        decoding="async"
        className="h-4 w-4 object-contain"
        aria-hidden="true"
      />
    )
  },
  {
    id: 'opencode',
    name: /* @wc-ignore */ 'OpenCode',
    url: 'https://opencode.ai/',
    icon: (
      <img
        src={interweaveAssetUrl('opencode.svg')}
        alt=""
        width={16}
        height={16}
        loading="lazy"
        decoding="async"
        className="h-4 w-4 object-contain dark:invert"
        aria-hidden="true"
      />
    )
  },
  {
    id: 'codex',
    name: /* @wc-ignore */ 'Codex',
    url: 'https://openai.com/codex/',
    icon: (
      <img
        src={interweaveAssetUrl('codex.svg')}
        alt=""
        width={16}
        height={16}
        loading="lazy"
        decoding="async"
        className="h-4 w-4 object-contain"
        aria-hidden="true"
      />
    )
  },
  {
    id: 'workbuddy',
    name: /* @wc-ignore */ 'WorkBuddy',
    url: 'https://www.workbuddy.cn/',
    icon: (
      <img
        src={interweaveAssetUrl('workbuddy.svg')}
        alt=""
        width={16}
        height={16}
        loading="lazy"
        decoding="async"
        className="h-4 w-4 rounded-full object-contain"
        aria-hidden="true"
      />
    )
  },
  {
    id: 'qwenwork',
    name: /* @wc-ignore */ '千问办公',
    url: 'https://www.aliyun.com/product/qwenwork',
    icon: (
      <>
        <img
          src={interweaveImageUrl('qianwen-light.png', 16)}
          alt=""
          width={16}
          height={16}
          loading="lazy"
          decoding="async"
          className="h-4 w-4 object-contain dark:hidden"
          aria-hidden="true"
        />
        <img
          src={interweaveImageUrl('qianwen-dark.png', 16)}
          alt=""
          width={16}
          height={16}
          loading="lazy"
          decoding="async"
          className="hidden h-4 w-4 object-contain dark:block"
          aria-hidden="true"
        />
      </>
    )
  },
  {
    id: 'doubao-work',
    name: /* @wc-ignore */ '豆包工作',
    url: 'https://www.doubao.com/work',
    icon: (
      <img
        src={interweaveImageUrl('doubao-work.png', 16)}
        alt=""
        width={16}
        height={16}
        loading="lazy"
        decoding="async"
        className="h-4 w-4 rounded-full object-cover"
        aria-hidden="true"
      />
    )
  }
]

export function FeaturesSection() {
  const localizedAgentNames: Record<string, string> = {
    qwenwork: '千问办公',
    'doubao-work': '豆包工作'
  }
  const linkDiagramRef = useElementParallax<HTMLDivElement>(14)
  const mapDiagramRef = useElementParallax<HTMLDivElement>(14)

  const interactionDetails = [
    {
      id: 'responsive',
      tag: '响应式布局',
      title: '宽屏窄窗，同样从容',
      description: '从全屏沉浸到贴边分屏，每一寸空间都保持舒展清晰。',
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
          <rect x="3" y="4" width="18" height="16" rx="2.5" />
          <line x1="9" y1="4" x2="9" y2="20" />
        </svg>
      )
    },
    {
      id: 'keyboard',
      tag: '键盘优先',
      title: '双手不离键盘',
      description: '浏览、检索、筛选与打标全程支持纯键盘操作，无需伸手碰鼠标。',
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
          <rect x="2" y="5" width="20" height="14" rx="2.5" />
          <path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 13h.01M18 13h.01M9 13h6" />
        </svg>
      )
    },
    {
      id: 'touch',
      tag: '触控友好',
      title: '指尖轻扫，随心漫游',
      description: '专为触控屏调校手势与触控区域，滑动画廊、预览图片与拖拽星图皆跟手自然。',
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
          <path d="M18 11V6a2 2 0 0 0-4 0v4" />
          <path d="M14 10V4a2 2 0 0 0-4 0v6" />
          <path d="M10 10.5V6a2 2 0 0 0-4 0v8" />
          <path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.9-5.9-2.4L3.3 16a2 2 0 0 1 2.8-2.8L8 15" />
        </svg>
      )
    }
  ]

  return (
    <section id="highlights" className="scroll-mt-20 mx-auto max-w-[1160px] px-5 py-24 sm:px-8 sm:py-36">
      <div className="max-w-[54ch]">
        <p className="text-xs font-semibold tracking-[0.08em] text-[var(--site-accent)] uppercase">核心体验</p>
        <h2 className={`${IW_SECTION_HEADING_CLASS} mt-3 text-[var(--site-ink)]`}>克制于形，周全于心</h2>
        <p className="mt-5 text-[18px] leading-[1.75] text-[var(--site-ink-secondary)] sm:text-[20px] sm:leading-[1.7]">
          不打扰你的文件，也不打扰你的专注。
        </p>
      </div>

      <div className="mt-14 grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Spotlight 1: Reference, Never Take Over */}
        <article className="grid grid-cols-1 items-center gap-10 overflow-hidden rounded-[32px] bg-[var(--site-bg-elevated)] p-8 sm:p-12 lg:col-span-12 lg:grid-cols-12 lg:gap-14 lg:p-16">
          <div className="lg:col-span-6">
            <p className="text-xs font-semibold tracking-[0.06em] text-[var(--site-accent)]">文件安全</p>
            <h3 className="mt-3 text-[28px] font-semibold leading-[1.2] tracking-[-0.025em] text-[var(--site-ink)] sm:text-[34px]">
              只连结，不接管
            </h3>
            <div className="mt-6 space-y-4 text-[16px] leading-[1.85] text-[var(--site-ink-secondary)] sm:text-[17px]">
              <p>原文件始终安然留在原地。任你在习惯的软件里自由编辑，从库中移除记录，硬盘上的原件依然毫发无损。</p>
              <p>
                应用运行期间改名或移动目录，文件系统监听会静默跟随；退出期间变动的条目会标为失效，随时可主动扫描并确认找回。
              </p>
            </div>
            <dl
              className="mt-8 grid grid-cols-3 gap-4 border-t border-[var(--site-border)] pt-6"
              aria-label="文件安全与跟随保障"
            >
              <div>
                <dt className="text-[13px] font-semibold text-[var(--site-ink)]">编辑同步</dt>
                <dd className="mt-1 text-xs leading-[1.5] text-[var(--site-ink-muted)]">原件直连</dd>
              </div>
              <div>
                <dt className="text-[13px] font-semibold text-[var(--site-ink)]">移动跟随</dt>
                <dd className="mt-1 text-xs leading-[1.5] text-[var(--site-ink-muted)]">静默更新</dd>
              </div>
              <div>
                <dt className="text-[13px] font-semibold text-[var(--site-accent)]">断链找回</dt>
                <dd className="mt-1 text-xs leading-[1.5] text-[var(--site-ink-muted)]">扫描确认</dd>
              </div>
            </dl>
          </div>

          <div ref={linkDiagramRef} className="will-change-transform lg:col-span-6" aria-hidden="true">
            <svg viewBox="0 0 520 260" className="h-auto w-full" fill="none">
              <defs>
                <radialGradient id="iw-link-halo" cx="55%" cy="50%" r="45%">
                  <stop offset="0%" stopColor="var(--site-accent)" stopOpacity="0.14" />
                  <stop offset="100%" stopColor="var(--site-accent)" stopOpacity="0" />
                </radialGradient>
              </defs>

              {/* Soft ambient radial glow + subtle geometric backdrop rings */}
              <circle cx="286" cy="130" r="118" fill="url(#iw-link-halo)" />
              <circle cx="286" cy="130" r="108" stroke="var(--site-border)" strokeOpacity="0.55" strokeWidth="1" />
              <circle
                cx="286"
                cy="130"
                r="64"
                stroke="var(--site-border)"
                strokeOpacity="0.8"
                strokeWidth="1"
                strokeDasharray="3 5"
              />

              {/* Top local file card */}
              <rect
                x="10"
                y="34"
                width="174"
                height="76"
                rx="22"
                fill="var(--site-bg-subtle)"
                stroke="var(--site-border)"
                strokeWidth="1.25"
              />
              <rect
                x="26"
                y="50"
                width="44"
                height="44"
                rx="14"
                fill="var(--site-accent-soft)"
                stroke="var(--site-accent)"
                strokeOpacity="0.28"
                strokeWidth="1.25"
              />
              {/* Image mountain & sun vector icon */}
              <path
                d="M37 80 L44 71 L49 77 L54 72 L59 80"
                stroke="var(--site-accent)"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx="43.5" cy="64" r="2.25" fill="var(--site-accent)" />
              <rect x="82" y="59" width="76" height="8" rx="4" fill="var(--site-ink)" fillOpacity="0.84" />
              <rect x="82" y="75" width="52" height="6" rx="3" fill="var(--site-ink-muted)" fillOpacity="0.5" />
              <circle
                cx="184"
                cy="72"
                r="4"
                fill="var(--site-bg-subtle)"
                stroke="var(--site-accent)"
                strokeWidth="1.75"
              />

              {/* Bottom local folder card */}
              <rect
                x="10"
                y="150"
                width="174"
                height="76"
                rx="22"
                fill="var(--site-bg-subtle)"
                stroke="var(--site-border)"
                strokeWidth="1.25"
              />
              <rect
                x="26"
                y="166"
                width="44"
                height="44"
                rx="14"
                fill="var(--site-accent-soft)"
                stroke="var(--site-accent)"
                strokeOpacity="0.28"
                strokeWidth="1.25"
              />
              {/* Folder vector icon */}
              <path
                d="M38 182.5 C38 181.1 39.1 180 40.5 180 H45.2 L47.4 182.5 H55.5 C56.9 182.5 58 183.6 58 185 V194.5 C58 195.9 56.9 197 55.5 197 H40.5 C39.1 197 38 195.9 38 194.5 Z"
                stroke="var(--site-accent)"
                strokeWidth="1.75"
                strokeLinejoin="round"
              />
              <rect x="82" y="175" width="82" height="8" rx="4" fill="var(--site-ink)" fillOpacity="0.84" />
              <rect x="82" y="191" width="58" height="6" rx="3" fill="var(--site-ink-muted)" fillOpacity="0.5" />
              <circle
                cx="184"
                cy="188"
                r="4"
                fill="var(--site-bg-subtle)"
                stroke="var(--site-accent)"
                strokeWidth="1.75"
              />

              {/* Layered soft-glow + crisp dashed link connectors */}
              <path
                d="M188 72 C 238 72, 236 130, 286 130"
                stroke="var(--site-accent)"
                strokeOpacity="0.16"
                strokeWidth="7"
                strokeLinecap="round"
              />
              <path
                d="M188 188 C 238 188, 236 130, 286 130"
                stroke="var(--site-accent)"
                strokeOpacity="0.16"
                strokeWidth="7"
                strokeLinecap="round"
              />
              <path
                d="M188 72 C 238 72, 236 130, 286 130"
                stroke="var(--site-accent)"
                strokeWidth="2"
                strokeDasharray="5 5"
                strokeLinecap="round"
              />
              <path
                d="M188 188 C 238 188, 236 130, 286 130"
                stroke="var(--site-accent)"
                strokeWidth="2"
                strokeDasharray="5 5"
                strokeLinecap="round"
              />

              {/* Convergence hub */}
              <circle cx="286" cy="130" r="15" fill="var(--site-accent)" fillOpacity="0.14" />
              <circle
                cx="286"
                cy="130"
                r="8"
                fill="var(--site-bg-subtle)"
                stroke="var(--site-accent)"
                strokeWidth="2"
              />
              <circle cx="286" cy="130" r="3.25" fill="var(--site-accent)" />

              {/* Interweave semantic card */}
              <rect
                x="300"
                y="44"
                width="210"
                height="172"
                rx="26"
                fill="var(--site-bg-subtle)"
                stroke="var(--site-accent)"
                strokeOpacity="0.45"
                strokeWidth="1.5"
              />
              {/* Top status bar with live-sync dot */}
              <circle cx="324" cy="68" r="4.5" fill="#30d158" />
              <rect x="338" y="64" width="76" height="8" rx="4" fill="var(--site-ink)" fillOpacity="0.86" />
              <rect x="466" y="64" width="22" height="8" rx="4" fill="var(--site-accent-soft)" />

              {/* Inner semantic preview block */}
              <rect
                x="320"
                y="88"
                width="170"
                height="58"
                rx="15"
                fill="var(--site-bg-elevated)"
                stroke="var(--site-border)"
                strokeWidth="1"
              />
              <rect x="334" y="102" width="84" height="7" rx="3.5" fill="var(--site-ink)" fillOpacity="0.72" />
              <rect
                x="334"
                y="116"
                width="134"
                height="5.5"
                rx="2.75"
                fill="var(--site-ink-muted)"
                fillOpacity="0.45"
              />
              <rect
                x="334"
                y="128"
                width="102"
                height="5.5"
                rx="2.75"
                fill="var(--site-ink-muted)"
                fillOpacity="0.35"
              />

              {/* Semantic tag pills */}
              <rect x="320" y="164" width="56" height="22" rx="11" fill="var(--site-accent-soft)" />
              <rect x="332" y="172.5" width="32" height="5" rx="2.5" fill="var(--site-accent)" fillOpacity="0.85" />

              <rect
                x="384"
                y="164"
                width="52"
                height="22"
                rx="11"
                fill="var(--site-bg-elevated)"
                stroke="var(--site-border)"
              />
              <rect x="396" y="172.5" width="28" height="5" rx="2.5" fill="var(--site-ink-muted)" fillOpacity="0.65" />

              <rect
                x="444"
                y="164"
                width="46"
                height="22"
                rx="11"
                fill="var(--site-bg-elevated)"
                stroke="var(--site-border)"
              />
              <rect x="455" y="172.5" width="24" height="5" rx="2.5" fill="var(--site-ink-muted)" fillOpacity="0.65" />
            </svg>
          </div>
        </article>

        {/* Asymmetric Pair Left: Multi-Format & Multi-Source (concentric: 32px = 12px + 20px) */}
        <article className="flex flex-col justify-between rounded-[32px] bg-[var(--site-bg-elevated)] p-5 lg:col-span-7">
          <div className="px-3 pt-3 sm:px-5 sm:pt-5">
            <p className="text-xs font-semibold tracking-[0.06em] text-[var(--site-accent)]">多种格式 · 即开即看</p>
            <h3 className="mt-2.5 text-[24px] font-semibold leading-[1.25] tracking-[-0.02em] text-[var(--site-ink)] sm:text-[26px]">
              多种类型，尽收一库
            </h3>
            <p className="mt-4 text-[16px] leading-[1.8] text-[var(--site-ink-secondary)]">
              图像、音视频、文档与网页同库收纳。画廊瀑布流一眼总览，按空格即可预览常见媒体与文档，也能绑定目录做单向增量同步。
            </p>
          </div>

          <div className="mt-9 space-y-2.5" aria-hidden="true">
            <div className="flex items-center justify-between rounded-xl bg-[var(--site-bg-subtle)] px-4 py-3.5 text-sm shadow-[0_1px_3px_rgb(0_0_0/0.04)] dark:shadow-none">
              <span className="truncate font-medium text-[var(--site-ink)]">~/Photos/Arch-Study.png</span>
              <span className="ml-3 shrink-0 font-medium text-[var(--site-accent)]">本地图像</span>
            </div>
            <div className="flex items-center justify-between rounded-xl bg-[var(--site-bg-subtle)]/85 px-4 py-3.5 text-sm">
              <span className="truncate text-[var(--site-ink-secondary)]">~/Studio/Ambient-Loop.mp3</span>
              <span className="ml-3 shrink-0 text-[var(--site-ink-muted)]">本地音频</span>
            </div>
            <div className="flex items-center justify-between rounded-xl bg-[var(--site-bg-subtle)]/70 px-4 py-3.5 text-sm">
              <span className="truncate text-[var(--site-ink-secondary)]">https://design.example.org/handbook</span>
              <span className="ml-3 shrink-0 text-[var(--site-ink-muted)]">网页链接</span>
            </div>
          </div>
        </article>

        {/* Asymmetric Pair Right: Flat Semantic Tags */}
        <article className="flex flex-col justify-between rounded-[32px] bg-[var(--site-bg-elevated)] p-8 sm:p-10 lg:col-span-5">
          <div>
            <p className="text-xs font-semibold tracking-[0.06em] text-[var(--site-accent)]">语义标签</p>
            <h3 className="mt-2.5 text-[24px] font-semibold leading-[1.25] tracking-[-0.02em] text-[var(--site-ink)] sm:text-[26px]">
              扁平标签，自由生长
            </h3>
            <p className="mt-4 text-[16px] leading-[1.8] text-[var(--site-ink-secondary)]">
              告别层层嵌套。随手贴上几个标签，输入即刻补全，跨主题联想自然浮现。
            </p>
          </div>

          <div className="mt-9 flex flex-wrap gap-2.5 text-sm text-[var(--site-ink-secondary)]" aria-hidden="true">
            <span className="rounded-full bg-[var(--site-bg-subtle)] px-4 py-1.5"># architecture</span>
            <span className="rounded-full bg-[var(--site-bg-subtle)] px-4 py-1.5"># typography</span>
            <span className="rounded-full bg-[var(--site-accent-soft)] px-4 py-1.5 font-medium text-[var(--site-accent)]">
              # reference
            </span>
            <span className="rounded-full bg-[var(--site-bg-subtle)] px-4 py-1.5"># shaders</span>
            <span className="rounded-full bg-[var(--site-bg-subtle)] px-4 py-1.5"># reading</span>
          </div>
        </article>

        {/* Spotlight 2: Cosmic Map View */}
        <article className="grid grid-cols-1 items-center gap-10 overflow-hidden rounded-[32px] bg-[var(--site-bg-elevated)] p-8 sm:p-12 lg:col-span-12 lg:grid-cols-12 lg:gap-14 lg:p-16">
          <div
            ref={mapDiagramRef}
            className="order-2 will-change-transform lg:order-1 lg:col-span-6"
            aria-hidden="true"
          >
            <svg viewBox="0 0 460 210" className="h-auto w-full" fill="none">
              <ellipse cx="230" cy="105" rx="188" ry="76" stroke="var(--site-border-strong)" strokeWidth="1" />
              <ellipse cx="230" cy="105" rx="124" ry="48" stroke="var(--site-border-strong)" strokeWidth="1" />
              <ellipse cx="230" cy="105" rx="64" ry="26" stroke="var(--site-border-strong)" strokeWidth="1" />

              <line
                x1="126"
                y1="68"
                x2="210"
                y2="96"
                stroke="var(--site-accent)"
                strokeOpacity="0.45"
                strokeWidth="1.5"
              />
              <line
                x1="210"
                y1="96"
                x2="318"
                y2="74"
                stroke="var(--site-accent)"
                strokeOpacity="0.45"
                strokeWidth="1.5"
              />
              <line
                x1="210"
                y1="96"
                x2="278"
                y2="148"
                stroke="var(--site-accent)"
                strokeOpacity="0.4"
                strokeWidth="1.5"
              />
              <line
                x1="126"
                y1="68"
                x2="152"
                y2="144"
                stroke="var(--site-accent)"
                strokeOpacity="0.35"
                strokeWidth="1.5"
              />

              <circle cx="210" cy="96" r="10" fill="var(--site-accent)" />
              <circle cx="210" cy="96" r="20" fill="var(--site-accent)" fillOpacity="0.16" />
              <circle cx="126" cy="68" r="7" fill="#ff9f0a" />
              <circle cx="318" cy="74" r="8" fill="#5e5ce6" />
              <circle cx="278" cy="148" r="6.5" fill="#30d158" />
              <circle cx="152" cy="144" r="6" fill="#ff375f" />
              <circle cx="378" cy="130" r="5" fill="var(--site-ink-muted)" fillOpacity="0.7" />
            </svg>
          </div>

          <div className="order-1 lg:order-2 lg:col-span-6">
            <p className="text-xs font-semibold tracking-[0.06em] text-[var(--site-accent)]">星图视图</p>
            <h3 className="mt-3 text-[28px] font-semibold leading-[1.2] tracking-[-0.025em] text-[var(--site-ink)] sm:text-[34px]">
              共享标签，星图自现
            </h3>
            <p className="mt-5 text-[16px] leading-[1.85] text-[var(--site-ink-secondary)] sm:text-[17px]">
              无需手工连线。星图随共享标签自然演化，让你在缩放漫游间，重逢尘封的灵感。
            </p>
          </div>
        </article>

        {/* Interaction & Craft Row: Responsive, Keyboard-First, Touch-Friendly */}
        {interactionDetails.map(item => (
          <article
            key={item.id}
            className="flex flex-col justify-between rounded-[32px] bg-[var(--site-bg-elevated)] p-8 sm:p-9 lg:col-span-4"
          >
            <div>
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[var(--site-accent-soft)] text-[var(--site-accent)]">
                  {item.icon}
                </span>
                <span className="text-xs font-medium text-[var(--site-ink-muted)]">{item.tag}</span>
              </div>
              <h3 className="mt-6 text-[20px] font-semibold leading-[1.3] tracking-[-0.02em] text-[var(--site-ink)] sm:text-[22px]">
                {item.title}
              </h3>
              <p className="mt-3.5 text-[15px] leading-[1.8] text-[var(--site-ink-secondary)]">{item.description}</p>
            </div>
          </article>
        ))}

        {/* Spotlight 3: Built-in Local MCP Service (concentric: 40px = 24px + 16px; 24px = 8px + 16px) */}
        <article className="grid grid-cols-1 items-center gap-6 rounded-[40px] bg-[var(--site-bg-elevated)] p-4 lg:col-span-12 lg:grid-cols-12 lg:gap-8">
          <div className="p-2 sm:p-6 lg:col-span-6 lg:p-8">
            <p className="text-xs font-semibold tracking-[0.06em] text-[var(--site-accent)]">内置 MCP</p>
            <h3 className="mt-3 text-[28px] font-semibold leading-[1.2] tracking-[-0.025em] text-[var(--site-ink)] sm:text-[34px]">
              一句话，交给你的 AI
            </h3>
            <p className="mt-5 text-[16px] leading-[1.85] text-[var(--site-ink-secondary)] sm:text-[17px]">
              开启本机 MCP 服务，即可用自然语言让常用 AI 助手检索资料、整理标签或同步目录。
            </p>

            {/* Compatible Agent ecosystem badges */}
            <ul className="mt-7 flex list-none flex-wrap items-center gap-2 p-0" aria-label="支持接入的常见 AI Agent">
              {AGENT_BADGES.map(agent => (
                <li key={agent.id}>
                  <a
                    href={agent.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`${SITE_FOCUS_RING_CLASS} inline-flex h-8 items-center gap-2 rounded-full bg-[var(--site-bg-subtle)] px-3 text-xs font-medium text-[var(--site-ink)] no-underline shadow-[0_1px_2px_rgb(0_0_0/0.04)] ring-1 ring-[var(--site-border)] transition-colors duration-150 hover:bg-[var(--site-bg)] hover:ring-[var(--site-accent)]/40 dark:shadow-none`}
                  >
                    <span className="flex shrink-0 items-center">{agent.icon}</span>
                    <span>{localizedAgentNames[agent.id] ?? agent.name}</span>
                  </a>
                </li>
              ))}
              <li>
                <span className="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--site-accent-soft)] px-3 text-xs font-medium text-[var(--site-accent)]">
                  <span aria-hidden="true">+</span>
                  <span>任意 MCP 助手</span>
                </span>
              </li>
            </ul>

            <p className="mt-5 text-xs leading-[1.7] text-[var(--site-ink-muted)]">
              默认关闭，仅监听本机（127.0.0.1），安全尽在掌握。
            </p>
          </div>

          <div className="space-y-4 lg:col-span-6">
            {/* Method 1 (Recommended): One-sentence natural language setup */}
            <div className="rounded-[24px] bg-[var(--site-bg-subtle)] p-4 shadow-[0_2px_10px_rgb(0_0_0/0.04)] dark:shadow-none">
              <div className="px-1">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-[15px] font-semibold text-[var(--site-ink)]">一句话接入</h4>
                  <span className="shrink-0 whitespace-nowrap rounded-full bg-[var(--site-accent-soft)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--site-accent)]">
                    推荐
                  </span>
                </div>
                <p className="mt-2 text-sm leading-[1.7] text-[var(--site-ink-secondary)]">
                  在<strong className="font-medium text-[var(--site-ink)]">设置 → 通用</strong>开启 MCP 后，对 AI 说：
                </p>
              </div>
              <div className="mt-3.5 flex items-center gap-3 rounded-lg bg-[var(--site-bg-elevated)] px-4 py-3 text-[14px] font-medium text-[var(--site-ink)] sm:text-[15px]">
                <span
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--site-accent)] text-white"
                  aria-hidden="true"
                >
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                  </svg>
                </span>
                <span>“帮我接入 Interweave MCP，地址是 {MCP_ENDPOINT}”</span>
              </div>
            </div>

            {/* Method 2: Manual endpoint config */}
            <div className="rounded-[24px] bg-[var(--site-bg-subtle)] p-4 shadow-[0_2px_10px_rgb(0_0_0/0.04)] dark:shadow-none">
              <div className="px-1">
                <h4 className="text-[15px] font-semibold text-[var(--site-ink)]">手动配置</h4>
                <p className="mt-2 text-sm leading-[1.7] text-[var(--site-ink-secondary)]">
                  将本机端点{' '}
                  <code className="rounded-md bg-[var(--site-bg-elevated)] px-1.5 py-0.5 font-mono text-xs text-[var(--site-ink)]">
                    {MCP_ENDPOINT}
                  </code>{' '}
                  填入客户端配置（默认端口 38415，支持自定义）。
                </p>
              </div>

              <pre className="mt-3.5 overflow-x-auto rounded-lg bg-[var(--site-bg-elevated)] p-4 font-mono text-xs leading-[1.65] text-[var(--site-ink-secondary)]">
                <code>{MCP_CONFIG_SNIPPET}</code>
              </pre>
            </div>
          </div>
        </article>

        {/* Spotlight 4: Extensions Center (concentric: 40px = 24px + 16px) */}
        <article className="grid grid-cols-1 items-center gap-6 rounded-[40px] bg-[var(--site-bg-elevated)] p-4 lg:col-span-12 lg:grid-cols-12 lg:gap-8">
          <div className="p-2 sm:p-6 lg:col-span-6 lg:p-8">
            <p className="text-xs font-semibold tracking-[0.06em] text-[var(--site-accent)]">扩展中心</p>
            <h3 className="mt-3 text-[28px] font-semibold leading-[1.2] tracking-[-0.025em] text-[var(--site-ink)] sm:text-[34px]">
              核心克制，能力无界
            </h3>
            <p className="mt-5 text-[16px] leading-[1.85] text-[var(--site-ink-secondary)] sm:text-[17px]">
              核心始终保持轻盈纯净，专项格式编辑与外延能力交由扩展中心按需装配。随用随启，关闭即静默回收，不需要的功能绝不打扰你。
            </p>
            <p className="mt-5 text-xs leading-[1.7] text-[var(--site-ink-muted)]">
              清晰标注内置 / 三方来源与离线 / 联网边界，能力边界一目了然。
            </p>
          </div>

          <div className="space-y-4 lg:col-span-6">
            <div className="rounded-[24px] bg-[var(--site-bg-subtle)] p-4 shadow-[0_2px_10px_rgb(0_0_0/0.04)] dark:shadow-none">
              <div className="px-1">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-[15px] font-semibold text-[var(--site-ink)]">纯文本编辑</h4>
                  <span className="shrink-0 whitespace-nowrap rounded-full bg-[var(--site-accent-soft)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--site-accent)]">
                    已内置
                  </span>
                </div>
                <p className="mt-2 text-sm leading-[1.7] text-[var(--site-ink-secondary)]">
                  在预览抽屉直接编辑纯文本文件并自动保存，支持撤销重做与安全写回原件。
                </p>
              </div>
              <div className="mt-3.5 flex flex-wrap gap-1.5 px-1 font-mono text-xs text-[var(--site-ink-secondary)]">
                <span className="rounded-md bg-[var(--site-bg-elevated)] px-2 py-1">.txt</span>
                <span className="rounded-md bg-[var(--site-bg-elevated)] px-2 py-1">.log</span>
                <span className="rounded-md bg-[var(--site-bg-elevated)] px-2 py-1">.csv</span>
                <span className="rounded-md bg-[var(--site-bg-elevated)] px-2 py-1">.tsv</span>
                <span className="rounded-md bg-[var(--site-bg-elevated)] px-2 py-1">.srt</span>
                <span className="rounded-md bg-[var(--site-bg-elevated)] px-2 py-1">.vtt</span>
                <span className="rounded-md bg-[var(--site-bg-elevated)] px-2 py-1">.tex</span>
                <span className="rounded-md bg-[var(--site-bg-elevated)] px-2 py-1 font-sans text-[var(--site-ink-muted)]">
                  等 11 种格式
                </span>
              </div>
            </div>

            <div className="rounded-[24px] bg-[var(--site-bg-subtle)] p-4 shadow-[0_2px_10px_rgb(0_0_0/0.04)] dark:shadow-none">
              <div className="px-1">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-[15px] font-semibold text-[var(--site-ink)]">热插拔扩展底座</h4>
                  <span className="shrink-0 whitespace-nowrap rounded-full bg-[var(--site-bg-elevated)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--site-ink-muted)] ring-1 ring-[var(--site-border)]">
                    持续演进
                  </span>
                </div>
                <p className="mt-2 text-sm leading-[1.7] text-[var(--site-ink-secondary)]">
                  内置与第三方扩展共用统一清单与按需加载协议，轻松承接更多格式阅读器、私有云与订阅能力。
                </p>
              </div>
              <div className="mt-3.5 flex flex-wrap gap-2 px-1 text-xs font-medium text-[var(--site-ink-secondary)]">
                <span className="rounded-full bg-[var(--site-bg-elevated)] px-3 py-1">本地离线</span>
                <span className="rounded-full bg-[var(--site-bg-elevated)] px-3 py-1">按需启停</span>
                <span className="rounded-full bg-[var(--site-bg-elevated)] px-3 py-1">热插拔架构</span>
              </div>
            </div>
          </div>
        </article>
      </div>

      {/* Quiet Local-First, Privacy, Performance & Offline Commitment Band */}
      <div className="mt-24 grid grid-cols-1 divide-y divide-[var(--site-border)] border-y border-[var(--site-border)] sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4">
        <div className="py-8 sm:pr-7">
          <h3 className="text-[17px] font-semibold tracking-[-0.015em] text-[var(--site-ink)]">原生流畅</h3>
          <p className="mt-2.5 text-sm leading-[1.8] text-[var(--site-ink-secondary)]">
            原生构建，瞬时启动，全天常驻亦轻盈无感。
          </p>
        </div>
        <div className="py-8 sm:px-7 lg:border-l lg:border-[var(--site-border)]">
          <h3 className="text-[17px] font-semibold tracking-[-0.015em] text-[var(--site-ink)]">隐私归你</h3>
          <p className="mt-2.5 text-sm leading-[1.8] text-[var(--site-ink-secondary)]">
            免账号、离线优先，资料库始终留在你的设备。
          </p>
        </div>
        <div className="py-8 sm:pr-7 lg:border-l lg:border-[var(--site-border)] lg:px-7">
          <h3 className="text-[17px] font-semibold tracking-[-0.015em] text-[var(--site-ink)]">克制守界</h3>
          <p className="mt-2.5 text-sm leading-[1.8] text-[var(--site-ink-secondary)]">
            绝不全盘扫描，只触碰你主动托付的目录。
          </p>
        </div>
        <div className="py-8 sm:pl-7 lg:border-l lg:border-[var(--site-border)]">
          <h3 className="text-[17px] font-semibold tracking-[-0.015em] text-[var(--site-ink)]">开源透明</h3>
          <p className="mt-2.5 text-sm leading-[1.8] text-[var(--site-ink-secondary)]">
            源码公开，附 SHA-256 校验文件，完整性随时可验。
          </p>
        </div>
      </div>
    </section>
  )
}
