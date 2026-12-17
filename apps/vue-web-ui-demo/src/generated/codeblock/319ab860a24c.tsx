import {
  lucideArrowRight,
  lucideClipboardPaste,
  lucideCopy,
  lucidePlus,
  lucideSparkles
} from '@greypan/web-ui/icons'
import { useState } from 'react'

export default function Demo() {
  const [prompt, setPrompt] = useState('')
  const [note, setNote] = useState('待整理会议纪要')
  const [draft, setDraft] = useState('这段文案适合放在产品发布页首屏。')
  const [status, setStatus] = useState('')

  return (
    <div className="flex w-full flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <span className="text-xs text-(--wui-color-text-secondary)">Ghost 图标 + Ghost 图标 · AI 对话输入</span>
        <web-ui-textarea
          full
          clearable
          rows={2}
          aria-label="AI 对话输入"
          value={prompt}
          placeholder="输入提示词，或点击右侧润色..."
          onInput={event => setPrompt(event.currentTarget.value)}
        >
          <web-ui-button
            slot="prefix"
            icon
            variant="ghost"
            size="24px"
            className="-ml-1 -my-0.5"
            aria-label="添加附件"
            onClick={() => setStatus('已打开附件选择器')}
          >
            <web-ui-icon icon={lucidePlus} size={14}></web-ui-icon>
          </web-ui-button>
          <web-ui-button
            slot="suffix"
            icon
            variant="ghost"
            size="24px"
            className="-mr-1 -my-0.5"
            aria-label="AI 润色"
            onClick={() => {
              setPrompt('请帮我把这段话改写得更简洁、有力量。')
              setStatus('已填入润色指令')
            }}
          >
            <web-ui-icon icon={lucideSparkles} size={14}></web-ui-icon>
          </web-ui-button>
        </web-ui-textarea>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-xs text-(--wui-color-text-secondary)">Secondary 图标 + Secondary 文字 · 快捷备注</span>
        <web-ui-textarea
          full
          rows={2}
          aria-label="快捷备注"
          value={note}
          placeholder="写下你的想法..."
          onInput={event => setNote(event.currentTarget.value)}
        >
          <web-ui-button
            slot="prefix"
            icon
            variant="secondary"
            size="24px"
            className="-ml-1 -my-0.5"
            aria-label="粘贴内容"
            onClick={() => {
              setNote(prev => (prev ? `${prev} · 已粘贴` : '来自剪贴板的备注'))
              setStatus('已插入粘贴内容')
            }}
          >
            <web-ui-icon icon={lucideClipboardPaste} size={14}></web-ui-icon>
          </web-ui-button>
          <web-ui-button
            slot="suffix"
            variant="secondary"
            size="24px"
            className="-mr-1 -my-0.5"
            onClick={() => setStatus(`已保存备注（${note.length} 字）`)}
          >
            保存
          </web-ui-button>
        </web-ui-textarea>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-xs text-(--wui-color-text-secondary)">Ghost 文字 + Ghost 图标 · 文案校对</span>
        <web-ui-textarea
          full
          rows={2}
          aria-label="文案校对"
          value={draft}
          placeholder="输入待校对文案..."
          onInput={event => setDraft(event.currentTarget.value)}
        >
          <web-ui-button
            slot="prefix"
            variant="ghost"
            size="24px"
            className="-ml-1 -my-0.5"
            onClick={() => setStatus('已切换为中文校对模式')}
          >
            中文
          </web-ui-button>
          <web-ui-button
            slot="suffix"
            icon
            variant="ghost"
            size="24px"
            className="-mr-1 -my-0.5"
            aria-label="复制文案"
            onClick={() => setStatus(`已复制 ${draft.length} 字文案`)}
          >
            <web-ui-icon icon={lucideCopy} size={14}></web-ui-icon>
          </web-ui-button>
        </web-ui-textarea>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-xs text-(--wui-color-text-secondary)">Secondary 文字 + Secondary 图标 · 模板发送</span>
        <web-ui-textarea full rows={2} aria-label="模板发送" placeholder="输入内容或从模板开始...">
          <web-ui-button
            slot="prefix"
            variant="secondary"
            size="24px"
            className="-ml-1 -my-0.5"
            onClick={() => setStatus('已加载回复模板')}
          >
            模板
          </web-ui-button>
          <web-ui-button
            slot="suffix"
            icon
            variant="secondary"
            size="24px"
            className="-mr-1 -my-0.5"
            aria-label="发送"
            onClick={() => setStatus('已发送消息')}
          >
            <web-ui-icon icon={lucideArrowRight} size={14}></web-ui-icon>
          </web-ui-button>
        </web-ui-textarea>
      </div>

      {status ? <output className="text-xs text-(--wui-color-text-secondary)">最近操作：{status}</output> : null}
    </div>
  )
}
