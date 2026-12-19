export function FeaturesSection() {
  return (
    <section id="highlights" className="scroll-mt-20 mx-auto max-w-[1160px] px-5 py-20 sm:px-8 sm:py-28">
      <div className="max-w-[60ch]">
        <h2 className="site-section-heading text-[var(--site-ink)]">克制的边界，长久的秩序</h2>
        <p className="mt-3 text-base text-[var(--site-ink-secondary)]">好工具不该绑架你的文件，也不该打断你的节奏。</p>
      </div>

      <div className="mt-12 grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Spotlight 1: Reference, Never Take Over */}
        <article className="grid grid-cols-1 items-center gap-8 rounded-[24px] border border-[var(--site-border)] bg-[var(--site-bg-elevated)] p-7 sm:p-10 lg:col-span-12 lg:grid-cols-12">
          <div className="lg:col-span-6">
            <h3 className="text-[22px] font-semibold leading-[1.3] tracking-[-0.015em] text-[var(--site-ink)]">
              只连结，不接管
            </h3>
            <p className="mt-3.5 text-base text-[var(--site-ink-secondary)]">
              你的文件始终留在原来的位置。Interweave
              不复制、不搬运、不改名；删去记录，原文件毫发无损。运行期间移动或重命名，监听机制会自动静默跟随。
            </p>
          </div>

          <div className="lg:col-span-6" aria-hidden="true">
            <svg viewBox="0 0 460 190" className="h-auto w-full" fill="none">
              <rect
                x="8"
                y="18"
                width="146"
                height="58"
                rx="14"
                stroke="var(--site-border-strong)"
                fill="var(--site-bg-subtle)"
              />
              <circle
                cx="34"
                cy="47"
                r="10"
                fill="var(--site-accent-soft)"
                stroke="var(--site-accent)"
                strokeWidth="1.5"
              />
              <rect x="54" y="37" width="76" height="7" rx="3.5" fill="var(--site-ink)" fillOpacity="0.82" />
              <rect x="54" y="51" width="52" height="5" rx="2.5" fill="var(--site-ink-muted)" fillOpacity="0.65" />

              <rect
                x="8"
                y="114"
                width="146"
                height="58"
                rx="14"
                stroke="var(--site-border-strong)"
                fill="var(--site-bg-subtle)"
              />
              <circle
                cx="34"
                cy="143"
                r="10"
                fill="var(--site-accent-soft)"
                stroke="var(--site-accent)"
                strokeWidth="1.5"
              />
              <rect x="54" y="133" width="80" height="7" rx="3.5" fill="var(--site-ink)" fillOpacity="0.82" />
              <rect x="54" y="147" width="60" height="5" rx="2.5" fill="var(--site-ink-muted)" fillOpacity="0.65" />

              <path
                d="M154 47 C 212 47, 212 95, 272 95"
                stroke="var(--site-accent)"
                strokeWidth="1.75"
                strokeDasharray="5 5"
              />
              <path
                d="M154 143 C 212 143, 212 95, 272 95"
                stroke="var(--site-accent)"
                strokeWidth="1.75"
                strokeDasharray="5 5"
              />
              <circle cx="272" cy="95" r="5" fill="var(--site-accent)" />

              <rect
                x="278"
                y="42"
                width="174"
                height="106"
                rx="18"
                stroke="var(--site-accent)"
                strokeOpacity="0.55"
                fill="var(--site-bg-subtle)"
              />
              <rect x="300" y="68" width="96" height="8" rx="4" fill="var(--site-ink)" fillOpacity="0.88" />
              <rect x="300" y="86" width="128" height="6" rx="3" fill="var(--site-ink-muted)" fillOpacity="0.6" />
              <rect x="300" y="102" width="108" height="6" rx="3" fill="var(--site-ink-muted)" fillOpacity="0.45" />
              <rect x="300" y="122" width="52" height="10" rx="5" fill="var(--site-accent-soft)" />
              <rect x="360" y="122" width="44" height="10" rx="5" fill="var(--site-accent-soft)" />
            </svg>
          </div>
        </article>

        {/* Asymmetric Pair Left: Multiple Sources */}
        <article className="flex flex-col justify-between rounded-[24px] border border-[var(--site-border)] bg-[var(--site-bg-elevated)] p-7 sm:p-9 lg:col-span-7">
          <div>
            <h3 className="text-[22px] font-semibold leading-[1.3] tracking-[-0.015em] text-[var(--site-ink)]">
              一处收纳，多源归拢
            </h3>
            <p className="mt-3 text-base text-[var(--site-ink-secondary)]">
              把本地文档、网页原址与备用入口合为一处，选定首选打开方式。也可按需绑定本地同步目录，增量收录更省心。
            </p>
          </div>

          <div className="mt-8 space-y-2.5" aria-hidden="true">
            <div className="flex items-center justify-between rounded-xl border border-[var(--site-border-strong)] bg-[var(--site-bg-subtle)] px-4 py-3 text-sm">
              <span className="truncate font-medium text-[var(--site-ink)]">~/Archive/Design-Systems.pdf</span>
              <span className="ml-3 shrink-0 font-medium text-[var(--site-accent)]">首选</span>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-[var(--site-border)] bg-[var(--site-bg-subtle)]/60 px-4 py-3 text-sm">
              <span className="truncate text-[var(--site-ink-secondary)]">https://design.example.org/handbook</span>
              <span className="ml-3 shrink-0 text-[var(--site-ink-muted)]">备用</span>
            </div>
          </div>
        </article>

        {/* Asymmetric Pair Right: Flat Semantic Tags */}
        <article className="flex flex-col justify-between rounded-[24px] border border-[var(--site-border)] bg-[var(--site-bg-elevated)] p-7 sm:p-9 lg:col-span-5">
          <div>
            <h3 className="text-[22px] font-semibold leading-[1.3] tracking-[-0.015em] text-[var(--site-ink)]">
              扁平标签，自由生长
            </h3>
            <p className="mt-3 text-base text-[var(--site-ink-secondary)]">
              告别层层嵌套的目录焦虑。随手贴上语义标签，同名自动复用，跨项目检索一触即达。
            </p>
          </div>

          <div className="mt-8 flex flex-wrap gap-2 text-sm text-[var(--site-ink-secondary)]" aria-hidden="true">
            <span className="rounded-lg bg-[var(--site-bg-subtle)] px-3 py-1.5"># architecture</span>
            <span className="rounded-lg bg-[var(--site-bg-subtle)] px-3 py-1.5"># typography</span>
            <span className="rounded-lg bg-[var(--site-accent-soft)] px-3 py-1.5 font-medium text-[var(--site-accent)]">
              # reference
            </span>
            <span className="rounded-lg bg-[var(--site-bg-subtle)] px-3 py-1.5"># shaders</span>
            <span className="rounded-lg bg-[var(--site-bg-subtle)] px-3 py-1.5"># reading</span>
          </div>
        </article>

        {/* Spotlight 2: Cosmic Map View */}
        <article className="grid grid-cols-1 items-center gap-8 rounded-[24px] border border-[var(--site-border)] bg-[var(--site-bg-elevated)] p-7 sm:p-10 lg:col-span-12 lg:grid-cols-12">
          <div className="order-2 lg:order-1 lg:col-span-6" aria-hidden="true">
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
              <circle cx="126" cy="68" r="7" fill="var(--site-accent)" fillOpacity="0.82" />
              <circle cx="318" cy="74" r="8" fill="#818cf8" />
              <circle cx="278" cy="148" r="6.5" fill="#2dd4bf" />
              <circle cx="152" cy="144" r="6" fill="var(--site-accent)" fillOpacity="0.72" />
              <circle cx="378" cy="130" r="5" fill="var(--site-ink-muted)" fillOpacity="0.7" />
            </svg>
          </div>

          <div className="order-1 lg:order-2 lg:col-span-6">
            <h3 className="text-[22px] font-semibold leading-[1.3] tracking-[-0.015em] text-[var(--site-ink)]">
              共享标签，星图自现
            </h3>
            <p className="mt-3.5 text-base text-[var(--site-ink-secondary)]">
              无需手工摆位或连线。星图随共享标签实时演化，主题星团、跨界桥接与久未重访的灵感一览无余。
            </p>
          </div>
        </article>
      </div>

      {/* Quiet Local-First Commitment Band */}
      <div className="mt-16 grid grid-cols-1 divide-y divide-[var(--site-border)] border-y border-[var(--site-border)] sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4">
        <div className="py-6 sm:pr-6">
          <h3 className="text-base font-semibold text-[var(--site-ink)]">免账号</h3>
          <p className="mt-1.5 text-sm text-[var(--site-ink-secondary)]">打开即用，不索取任何个人资料。</p>
        </div>
        <div className="py-6 sm:px-6 lg:border-l lg:border-[var(--site-border)]">
          <h3 className="text-base font-semibold text-[var(--site-ink)]">纯本地</h3>
          <p className="mt-1.5 text-sm text-[var(--site-ink-secondary)]">索引与备注只留在你的设备上，不上传云端。</p>
        </div>
        <div className="py-6 sm:pr-6 lg:border-l lg:border-[var(--site-border)] lg:px-6">
          <h3 className="text-base font-semibold text-[var(--site-ink)]">不越界</h3>
          <p className="mt-1.5 text-sm text-[var(--site-ink-secondary)]">绝不全盘扫描，只触碰你主动交给它的内容。</p>
        </div>
        <div className="py-6 sm:pl-6 lg:border-l lg:border-[var(--site-border)]">
          <h3 className="text-base font-semibold text-[var(--site-ink)]">真原生</h3>
          <p className="mt-1.5 text-sm text-[var(--site-ink-secondary)]">Wails 3 与 Go 驱动，轻巧启动，安静常驻。</p>
        </div>
      </div>
    </section>
  )
}
