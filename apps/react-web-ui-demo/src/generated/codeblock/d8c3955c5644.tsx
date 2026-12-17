import { lucideArrowRight, lucideClipboardPaste, lucideCopy, lucidePlus, lucideSparkles } from '@greypan/web-ui/icons'
import { useState } from 'react'

export default function Demo() {
  const [prompt, setPrompt] = useState('')
  const [note, setNote] = useState('Meeting notes to organize')
  const [draft, setDraft] = useState('This copy works well for the launch hero section.')
  const [status, setStatus] = useState('')

  return (
    <div className="flex w-full flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <span className="text-xs text-(--wui-color-text-secondary)">Ghost icon + Ghost icon · AI prompt</span>
        <web-ui-textarea
          full
          clearable
          rows={2}
          aria-label="AI prompt"
          value={prompt}
          placeholder="Type a prompt, or polish with AI..."
          onInput={event => setPrompt(event.currentTarget.value)}
        >
          <web-ui-button
            slot="prefix"
            icon
            variant="ghost"
            size="24px"
            className="-ml-1 -my-0.5"
            aria-label="Add attachment"
            onClick={() => setStatus('Attachment picker opened')}
          >
            <web-ui-icon icon={lucidePlus} size={14}></web-ui-icon>
          </web-ui-button>
          <web-ui-button
            slot="suffix"
            icon
            variant="ghost"
            size="24px"
            className="-mr-1 -my-0.5"
            aria-label="Polish with AI"
            onClick={() => {
              setPrompt('Rewrite this paragraph to be tighter and clearer.')
              setStatus('Polish instruction inserted')
            }}
          >
            <web-ui-icon icon={lucideSparkles} size={14}></web-ui-icon>
          </web-ui-button>
        </web-ui-textarea>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-xs text-(--wui-color-text-secondary)">Secondary icon + Secondary text · Quick note</span>
        <web-ui-textarea
          full
          rows={2}
          aria-label="Quick note"
          value={note}
          placeholder="Jot down a thought..."
          onInput={event => setNote(event.currentTarget.value)}
        >
          <web-ui-button
            slot="prefix"
            icon
            variant="secondary"
            size="24px"
            className="-ml-1 -my-0.5"
            aria-label="Paste text"
            onClick={() => {
              setNote(prev => (prev ? `${prev} · pasted` : 'Pasted from clipboard'))
              setStatus('Clipboard snippet inserted')
            }}
          >
            <web-ui-icon icon={lucideClipboardPaste} size={14}></web-ui-icon>
          </web-ui-button>
          <web-ui-button
            slot="suffix"
            variant="secondary"
            size="24px"
            className="-mr-1 -my-0.5"
            onClick={() => setStatus(`Note saved (${note.length} chars)`)}
          >
            Save
          </web-ui-button>
        </web-ui-textarea>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-xs text-(--wui-color-text-secondary)">Ghost text + Ghost icon · Copy review</span>
        <web-ui-textarea
          full
          rows={2}
          aria-label="Copy review"
          value={draft}
          placeholder="Enter copy to review..."
          onInput={event => setDraft(event.currentTarget.value)}
        >
          <web-ui-button
            slot="prefix"
            variant="ghost"
            size="24px"
            className="-ml-1 -my-0.5"
            onClick={() => setStatus('Switched to English review mode')}
          >
            EN
          </web-ui-button>
          <web-ui-button
            slot="suffix"
            icon
            variant="ghost"
            size="24px"
            className="-mr-1 -my-0.5"
            aria-label="Copy text"
            onClick={() => setStatus(`Copied ${draft.length} characters`)}
          >
            <web-ui-icon icon={lucideCopy} size={14}></web-ui-icon>
          </web-ui-button>
        </web-ui-textarea>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-xs text-(--wui-color-text-secondary)">
          Secondary text + Secondary icon · Template send
        </span>
        <web-ui-textarea full rows={2} aria-label="Template send" placeholder="Write a message or load a template...">
          <web-ui-button
            slot="prefix"
            variant="secondary"
            size="24px"
            className="-ml-1 -my-0.5"
            onClick={() => setStatus('Reply template loaded')}
          >
            Template
          </web-ui-button>
          <web-ui-button
            slot="suffix"
            icon
            variant="secondary"
            size="24px"
            className="-mr-1 -my-0.5"
            aria-label="Send"
            onClick={() => setStatus('Message sent')}
          >
            <web-ui-icon icon={lucideArrowRight} size={14}></web-ui-icon>
          </web-ui-button>
        </web-ui-textarea>
      </div>

      {status ? <output className="text-xs text-(--wui-color-text-secondary)">Last action: {status}</output> : null}
    </div>
  )
}
