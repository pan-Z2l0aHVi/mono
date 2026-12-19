export function FeaturesSection() {
  return (
    <section id="highlights" className="scroll-mt-20 mx-auto max-w-[1160px] px-5 py-20 sm:px-8 sm:py-28">
      <div className="max-w-[62ch]">
        <h2 className="site-section-heading text-[var(--site-ink)]">为长久收藏而设计，克制而可靠</h2>
        <p className="mt-3 text-base text-[var(--site-ink-secondary)]">
          从文件安全到知识发现，每一条边界都围绕「少打扰、好找回」展开。
        </p>
      </div>

      <div className="mt-12 grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Spotlight 1: Reference, Never Take Over */}
        <article className="grid grid-cols-1 items-center gap-8 rounded-[24px] border border-[var(--site-border)] bg-[var(--site-bg-elevated)] p-7 sm:p-10 lg:col-span-12 lg:grid-cols-12">
          <div className="lg:col-span-6">
            <h3 className="text-[22px] font-semibold leading-[1.3] tracking-[-0.015em] text-[var(--site-ink)]">
              只引用外部内容，绝不接管你的文件
            </h3>
            <p className="mt-3.5 text-base text-[var(--site-ink-secondary)]">
              Interweave
              不会复制、移动、重命名或删除磁盘上的任何原文件与网页。在库中移除一条资源，仅会移除索引记录本身；运行期间本地文件移动或改名时，监听机制会自动静默跟随。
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
              一条资源，统一管理多个来源
            </h3>
            <p className="mt-3 text-base text-[var(--site-ink-secondary)]">
              把同一份资料的本地文件、网页链接与备用入口收拢在一条资源之下，并指定首选打开方式。支持按需配置本地同步文件夹进行单向增量同步，减少手工录入。
            </p>
          </div>

          <div className="mt-8 space-y-2.5" aria-hidden="true">
            <div className="flex items-center justify-between rounded-xl border border-[var(--site-border-strong)] bg-[var(--site-bg-subtle)] px-4 py-3 text-sm">
              <span className="truncate font-medium text-[var(--site-ink)]">~/Archive/Design-Systems.pdf</span>
              <span className="ml-3 shrink-0 font-medium text-[var(--site-accent)]">首选来源</span>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-[var(--site-border)] bg-[var(--site-bg-subtle)]/60 px-4 py-3 text-sm">
              <span className="truncate text-[var(--site-ink-secondary)]">https://design.example.org/handbook</span>
              <span className="ml-3 shrink-0 text-[var(--site-ink-muted)]">备用入口</span>
            </div>
          </div>
        </article>

        {/* Asymmetric Pair Right: Flat Semantic Tags */}
        <article className="flex flex-col justify-between rounded-[24px] border border-[var(--site-border)] bg-[var(--site-bg-elevated)] p-7 sm:p-9 lg:col-span-5">
          <div>
            <h3 className="text-[22px] font-semibold leading-[1.3] tracking-[-0.015em] text-[var(--site-ink)]">
              扁平语义标签，告别目录焦虑
            </h3>
            <p className="mt-3 text-base text-[var(--site-ink-secondary)]">
              无需维护复杂的嵌套文件夹或标签层级。随时为资源添上直觉的语义标签，相同名称自动复用，跨项目检索一目了然。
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
              由共享标签自然浮现的宇宙星图
            </h3>
            <p className="mt-3.5 text-base text-[var(--site-ink-secondary)]">
              无需手工拖拽节点或绘制连线。星图视图根据资源之间共享的语义标签实时生成，帮你一眼发现聚合的主题星团、连接不同领域的桥接资源，以及久未重访的孤立灵感。
            </p>
          </div>
        </article>
      </div>

      {/* Quiet Local-First Commitment Band */}
      <div className="mt-16 grid grid-cols-1 divide-y divide-[var(--site-border)] border-y border-[var(--site-border)] sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4">
        <div className="py-6 sm:pr-6">
          <h3 className="text-base font-semibold text-[var(--site-ink)]">无需注册账号</h3>
          <p className="mt-1.5 text-sm text-[var(--site-ink-secondary)]">
            打开即用，所有资源索引与配置完全保存在本地设备中。
          </p>
        </div>
        <div className="py-6 sm:px-6 lg:border-l lg:border-[var(--site-border)]">
          <h3 className="text-base font-semibold text-[var(--site-ink)]">不做云端同步</h3>
          <p className="mt-1.5 text-sm text-[var(--site-ink-secondary)]">
            你的收藏记录、备注与本地路径不会上传到任何远程服务器。
          </p>
        </div>
        <div className="py-6 sm:pr-6 lg:border-l lg:border-[var(--site-border)] lg:px-6">
          <h3 className="text-base font-semibold text-[var(--site-ink)]">不做全盘扫描</h3>
          <p className="mt-1.5 text-sm text-[var(--site-ink-secondary)]">
            仅处理你主动添加的资源或显式配置的同步目录，不窥探磁盘。
          </p>
        </div>
        <div className="py-6 sm:pl-6 lg:border-l lg:border-[var(--site-border)]">
          <h3 className="text-base font-semibold text-[var(--site-ink)]">原生轻量体验</h3>
          <p className="mt-1.5 text-sm text-[var(--site-ink-secondary)]">
            基于 Wails 3 与 Go 后端构建，启动迅速、资源占用克制。
          </p>
        </div>
      </div>
    </section>
  )
}
