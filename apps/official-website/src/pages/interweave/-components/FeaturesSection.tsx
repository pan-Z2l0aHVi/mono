// cspell:words doubao qianwen qwenwork
import { MCP_ENDPOINT } from '../-utils/constants'
import { interweaveAssetUrl, interweaveImageUrl } from '../-utils/media'
import { useElementParallax } from '../-utils/use-scroll-motion'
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
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="0.5" y="0.5" width="23" height="23" rx="5.5" fill="#FFFFFF" stroke="rgba(0,0,0,0.08)" />
        <g transform="translate(3.6 3.6) scale(0.7)">
          <path
            fill="#000000"
            fillRule="evenodd"
            d="M9.205 8.658v-2.26c0-.19.072-.333.238-.428l4.543-2.616c.619-.357 1.356-.523 2.117-.523 2.854 0 4.662 2.212 4.662 4.566 0 .167 0 .357-.024.547l-4.71-2.759a.797.797 0 00-.856 0l-5.97 3.473zm10.609 8.8V12.06c0-.333-.143-.57-.429-.737l-5.97-3.473 1.95-1.118a.433.433 0 01.476 0l4.543 2.617c1.309.76 2.189 2.378 2.189 3.948 0 1.808-1.07 3.473-2.76 4.163zM7.802 12.703l-1.95-1.142c-.167-.095-.239-.238-.239-.428V5.899c0-2.545 1.95-4.472 4.591-4.472 1 0 1.927.333 2.712.928L8.23 5.067c-.285.166-.428.404-.428.737v6.898zM12 15.128l-2.795-1.57v-3.33L12 8.658l2.795 1.57v3.33L12 15.128zm1.796 7.23c-1 0-1.927-.332-2.712-.927l4.686-2.712c.285-.166.428-.404.428-.737v-6.898l1.974 1.142c.167.095.238.238.238.428v5.233c0 2.545-1.974 4.472-4.614 4.472zm-5.637-5.303l-4.544-2.617c-1.308-.761-2.188-2.378-2.188-3.948A4.482 4.482 0 014.21 6.327v5.423c0 .333.143.571.428.738l5.947 3.449-1.95 1.118a.432.432 0 01-.476 0zm-.262 3.9c-2.688 0-4.662-2.021-4.662-4.519 0-.19.024-.38.047-.57l4.686 2.71c.286.167.571.167.856 0l5.97-3.448v2.26c0 .19-.07.333-.237.428l-4.543 2.616c-.619.357-1.356.523-2.117.523zm5.899 2.83a5.947 5.947 0 005.827-4.756C22.287 18.339 24 15.84 24 13.296c0-1.665-.713-3.282-1.998-4.448.119-.5.19-.999.19-1.498 0-3.401-2.759-5.947-5.946-5.947-.642 0-1.26.095-1.88.31A5.962 5.962 0 0010.205 0a5.947 5.947 0 00-5.827 4.757C1.713 5.447 0 7.945 0 10.49c0 1.666.713 3.283 1.998 4.448-.119.5-.19 1-.19 1.499 0 3.401 2.759 5.946 5.946 5.946.642 0 1.26-.095 1.88-.309a5.96 5.96 0 004.162 1.713z"
          />
        </g>
      </svg>
    )
  },
  {
    id: 'claude',
    name: /* @wc-ignore */ 'Claude Desktop',
    url: 'https://claude.ai/download',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M4.709 15.955l4.72-2.647.08-.23-.08-.128H9.2l-.79-.048-2.698-.073-2.339-.097-2.266-.122-.571-.121L0 11.784l.055-.352.48-.321.686.06 1.52.103 2.278.158 1.652.097 2.449.255h.389l.055-.157-.134-.098-.103-.097-2.358-1.596-2.552-1.688-1.336-.972-.724-.491-.364-.462-.158-1.008.656-.722.881.06.225.061.893.686 1.908 1.476 2.491 1.833.365.304.145-.103.019-.073-.164-.274-1.355-2.446-1.446-2.49-.644-1.032-.17-.619a2.97 2.97 0 01-.104-.729L6.283.134 6.696 0l.996.134.42.364.62 1.414 1.002 2.229 1.555 3.03.456.898.243.832.091.255h.158V9.01l.128-1.706.237-2.095.23-2.695.08-.76.376-.91.747-.492.584.28.48.685-.067.444-.286 1.851-.559 2.903-.364 1.942h.212l.243-.242.985-1.306 1.652-2.064.73-.82.85-.904.547-.431h1.033l.76 1.129-.34 1.166-1.064 1.347-.881 1.142-1.264 1.7-.79 1.36.073.11.188-.02 2.856-.606 1.543-.28 1.841-.315.833.388.091.395-.328.807-1.969.486-2.309.462-3.439.813-.042.03.049.061 1.549.146.662.036h1.622l3.02.225.79.522.474.638-.079.485-1.215.62-1.64-.389-3.829-.91-1.312-.329h-.182v.11l1.093 1.068 2.006 1.81 2.509 2.33.127.578-.322.455-.34-.049-2.205-1.657-.851-.747-1.926-1.62h-.128v.17l.444.649 2.345 3.521.122 1.08-.17.353-.608.213-.668-.122-1.374-1.925-1.415-2.167-1.143-1.943-.14.08-.674 7.254-.316.37-.729.28-.607-.461-.322-.747.322-1.476.389-1.924.315-1.53.286-1.9.17-.632-.012-.042-.14.018-1.434 1.967-2.18 2.945-1.726 1.845-.414.164-.717-.37.067-.662.401-.589 2.388-3.036 1.44-1.882.93-1.086-.006-.158h-.055L4.132 18.56l-1.13.146-.487-.456.061-.746.231-.243 1.908-1.312-.006.006z"
          fill="#D97757"
          fillRule="nonzero"
        />
      </svg>
    )
  },
  {
    id: 'cursor',
    name: /* @wc-ignore */ 'Cursor',
    url: 'https://cursor.com/',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="iw-cursor-bg" x1="0" y1="0" x2="24" y2="24" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#1E293B" />
            <stop offset="100%" stopColor="#0F172A" />
          </linearGradient>
          <linearGradient id="iw-cursor-cube" x1="4" y1="3" x2="20" y2="21" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="65%" stopColor="#CBD5E1" />
            <stop offset="100%" stopColor="#60A5FA" />
          </linearGradient>
        </defs>
        <rect
          x="0.5"
          y="0.5"
          width="23"
          height="23"
          rx="5.5"
          fill="url(#iw-cursor-bg)"
          stroke="rgba(148,163,184,0.28)"
        />
        <g transform="translate(3.6 3.6) scale(0.7)">
          <path
            fill="url(#iw-cursor-cube)"
            fillRule="evenodd"
            d="M22.106 5.68L12.5.135a.998.998 0 00-.998 0L1.893 5.68a.84.84 0 00-.419.726v11.186c0 .3.16.577.42.727l9.607 5.547a.999.999 0 00.998 0l9.608-5.547a.84.84 0 00.42-.727V6.407a.84.84 0 00-.42-.726zm-.603 1.176L12.228 22.92c-.063.108-.228.064-.228-.061V12.34a.59.59 0 00-.295-.51l-9.11-5.26c-.107-.062-.063-.228.062-.228h18.55c.264 0 .428.286.296.514z"
          />
        </g>
      </svg>
    )
  },
  {
    id: 'opencode',
    name: /* @wc-ignore */ 'OpenCode',
    url: 'https://opencode.ai/',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true" className="dark:invert">
        <rect x="4" y="2" width="16" height="20" rx="2.5" fill="#211E1E" />
        <rect x="8" y="6" width="8" height="12" fill="#F1ECEC" />
        <rect x="8" y="12" width="8" height="6" fill="#CFCECD" />
      </svg>
    )
  },
  {
    id: 'codex',
    name: /* @wc-ignore */ 'Codex',
    url: 'https://openai.com/codex/',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="iw-codex-grad" x1="12" x2="12" y1="3" y2="21" gradientUnits="userSpaceOnUse">
            <stop stopColor="#B1A7FF" />
            <stop offset="0.5" stopColor="#7A9DFF" />
            <stop offset="1" stopColor="#3941FF" />
          </linearGradient>
        </defs>
        <path
          d="M9.064 3.344a4.578 4.578 0 012.285-.312c1 .115 1.891.54 2.673 1.275.01.01.024.017.037.021a.09.09 0 00.043 0 4.55 4.55 0 013.046.275l.047.022.116.057a4.581 4.581 0 012.188 2.399c.209.51.313 1.041.315 1.595a4.24 4.24 0 01-.134 1.223.123.123 0 00.03.115c.594.607.988 1.33 1.183 2.17.289 1.425-.007 2.71-.887 3.854l-.136.166a4.548 4.548 0 01-2.201 1.388.123.123 0 00-.081.076c-.191.551-.383 1.023-.74 1.494-.9 1.187-2.222 1.846-3.711 1.838-1.187-.006-2.239-.44-3.157-1.302a.107.107 0 00-.105-.024c-.388.125-.78.143-1.204.138a4.441 4.441 0 01-1.945-.466 4.544 4.544 0 01-1.61-1.335c-.152-.202-.303-.392-.414-.617a5.81 5.81 0 01-.37-.961 4.582 4.582 0 01-.014-2.298.124.124 0 00.006-.056.085.085 0 00-.027-.048 4.467 4.467 0 01-1.034-1.651 3.896 3.896 0 01-.251-1.192 5.189 5.189 0 01.141-1.6c.337-1.112.982-1.985 1.933-2.618.212-.141.413-.251.601-.33.215-.089.43-.164.646-.227a.098.098 0 00.065-.066 4.51 4.51 0 01.829-1.615 4.535 4.535 0 011.837-1.388zm3.482 10.565a.637.637 0 000 1.272h3.636a.637.637 0 100-1.272h-3.636zM8.462 9.23a.637.637 0 00-1.106.631l1.272 2.224-1.266 2.136a.636.636 0 101.095.649l1.454-2.455a.636.636 0 00.005-.64L8.462 9.23z"
          fill="url(#iw-codex-grad)"
        />
      </svg>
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
          className="h-4 w-4 object-contain dark:hidden"
          aria-hidden="true"
        />
        <img
          src={interweaveImageUrl('qianwen-dark.png', 16)}
          alt=""
          width={16}
          height={16}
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
      description: '浏览、检索、筛选与打标全程快捷键直达，一气呵成。',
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
      description: '专为触控屏调校手势与点按热区，滑动画廊、缩放星图皆跟手自然。',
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
        <h2 className="iw-section-heading mt-3 text-[var(--site-ink)]">克制于形，周全于心</h2>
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
                    className="site-focus-ring inline-flex h-8 items-center gap-2 rounded-full bg-[var(--site-bg-subtle)] px-3 text-xs font-medium text-[var(--site-ink)] no-underline shadow-[0_1px_2px_rgb(0_0_0/0.04)] ring-1 ring-[var(--site-border)] transition-colors duration-150 hover:bg-[var(--site-bg)] hover:ring-[var(--site-accent)]/40 dark:shadow-none"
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
            免账号、纯离线，所有数据仅留存于你的设备。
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
            源码公开，附带校验和，随时可自行验证。
          </p>
        </div>
      </div>
    </section>
  )
}
