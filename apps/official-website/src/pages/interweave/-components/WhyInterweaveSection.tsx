import layersIcon from '@/assets/interweave/icon-why-layers.svg?raw'
import unionIcon from '@/assets/interweave/icon-why-union.svg?raw'
import unlockedIcon from '@/assets/interweave/icon-why-unlocked.svg?raw'

import { IW_SECTION_HEADING_CLASS } from '../-styles/classes'

import { InlineSvg } from './InlineSvg'

export function WhyInterweaveSection() {
  const pillars = [
    {
      id: 'single-folder',
      eyebrow: '多维归属',
      title: '一份资料，多重归属',
      description: '不再为放进哪个文件夹纠结。贴上多个标签，同一份资料自然融入每个相关主题。',
      icon: <InlineSvg markup={layersIcon} />
    },
    {
      id: 'fragmented-sources',
      eyebrow: '一处相逢',
      title: '本地与网页，不再分隔',
      description: '本地的图像、音视频与文档，连同收藏的网页灵感，都在同一片空间里自由交汇。',
      icon: <InlineSvg markup={unionIcon} />
    },
    {
      id: 'lock-in-dilemma',
      eyebrow: '自由无锁',
      title: '文件始终属于你',
      description:
        '不把素材锁进私有库。应用运行时自由编辑、改名或移动目录，依然静默跟随；即便原件走散，也能随时扫描找回。',
      icon: <InlineSvg markup={unlockedIcon} />
    }
  ]

  return (
    <section id="why" className="scroll-mt-20 mx-auto max-w-[1160px] px-5 py-24 sm:px-8 sm:py-36">
      <div className="max-w-[54ch]">
        <p className="text-xs font-semibold tracking-[0.08em] text-[var(--site-accent)] uppercase">
          为什么是 Interweave
        </p>
        <h2 className={`${IW_SECTION_HEADING_CLASS} mt-3 text-[var(--site-ink)]`}>超出文件管理器界限</h2>
        <p className="mt-5 text-[18px] leading-[1.75] text-[var(--site-ink-secondary)] sm:text-[20px] sm:leading-[1.7]">
          不是传统文件管理器。文件夹决定文件放在哪，Interweave 决定它们与什么相连。
        </p>
      </div>

      <div className="mt-14 grid grid-cols-1 gap-6 lg:grid-cols-3">
        {pillars.map(item => (
          <article
            key={item.id}
            className="flex flex-col justify-between rounded-[32px] bg-[var(--site-bg-elevated)] p-8 sm:p-10"
          >
            <div>
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--site-accent-soft)] text-[var(--site-accent)]">
                {item.icon}
              </div>
              <p className="mt-7 text-xs font-medium tracking-[0.04em] text-[var(--site-ink-muted)]">{item.eyebrow}</p>
              <h3 className="mt-2.5 text-[22px] font-semibold leading-[1.3] tracking-[-0.02em] text-[var(--site-ink)] sm:text-[24px]">
                {item.title}
              </h3>
              <p className="mt-4 text-[15px] leading-[1.85] text-[var(--site-ink-secondary)] sm:text-[16px]">
                {item.description}
              </p>
            </div>
          </article>
        ))}
      </div>
    </section>
  )
}
