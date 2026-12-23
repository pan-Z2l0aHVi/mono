export interface ExtensionResourceContext {
  id: string
  sourceId?: string
  title: string
  path: string
  mediaUrl: string
  available: boolean
}

export interface ExtensionHost {
  context: {
    slot: string
    locale?: string
    resource?: ExtensionResourceContext
    arg1?: unknown
    arg2?: unknown
    arg3?: unknown
  }
  fs: {
    readText(
      resourceId: string,
      sourceId?: string
    ): Promise<{ content: string; revision: string; lineEnding: string; hasBOM: boolean }>
    writeText(
      resourceId: string,
      content: string,
      revision: string,
      meta?: { sourceId?: string; lineEnding?: string; hasBOM?: boolean }
    ): Promise<{ revision: string; sizeBytes: number }>
  }
  ui: {
    toast(message: string, type?: 'info' | 'success' | 'error'): void
    confirm(options: { title: string; message: string }): Promise<boolean>
  }
  invoke<T = unknown>(action: string, payload?: unknown): Promise<T>
  setDirty(dirty: boolean): void
  onSaved?(info: { resourceId: string; revision: string; sizeBytes: number }): void
  readonly?: boolean
  signal: AbortSignal
}

export interface ExtensionMountHandle {
  unmount(): void
  update?(nextHost: ExtensionHost): void
}

interface Labels {
  read: string
  edit: string
  save: string
  saving: string
  discard: string
  unsaved: string
  loading: string
  savedToast: string
  saveFailedToast: string
  conflictMessage: string
  reload: string
  unavailable: string
  discardTitle: string
  discardMessage: string
  emptyPlaceholder: string
}

function getLabels(locale?: string): Labels {
  const isEn = typeof locale === 'string' && locale.toLowerCase().startsWith('en')
  if (isEn) {
    return {
      read: 'Read',
      edit: 'Edit',
      save: 'Save',
      saving: 'Saving…',
      discard: 'Discard',
      unsaved: 'Unsaved',
      loading: 'Loading document…',
      savedToast: 'Document saved',
      saveFailedToast: 'Failed to save document',
      conflictMessage: 'The file was modified externally. Reload the latest content before saving.',
      reload: 'Reload',
      unavailable: 'Local file is unavailable for editing.',
      discardTitle: 'Discard unsaved changes?',
      discardMessage: 'Your unsaved edits will be lost.',
      emptyPlaceholder: 'Start writing…'
    }
  }
  return {
    read: '阅读',
    edit: '编辑',
    save: '保存',
    saving: '保存中…',
    discard: '放弃修改',
    unsaved: '未保存',
    loading: '正在加载文档…',
    savedToast: '文档已保存',
    saveFailedToast: '保存文档失败',
    conflictMessage: '文件已被外部修改，请重新加载最新内容后再保存。',
    reload: '重新加载',
    unavailable: '本地文件当前不可用，无法编辑。',
    discardTitle: '放弃未保存的修改？',
    discardMessage: '未保存的编辑内容将会丢失。',
    emptyPlaceholder: '开始输入内容…'
  }
}

const STYLE_ID = 'interweave-ext-document-editor-style'

function ensureStyles() {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = `
.iw-doc-editor {
  display: flex;
  flex-direction: column;
  height: 100%;
  width: 100%;
  min-height: 0;
  color: var(--wui-color-text, inherit);
  background: var(--wui-color-surface, transparent);
}
.iw-doc-editor__bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--wui-color-border, rgba(127, 127, 127, 0.2));
  flex-shrink: 0;
}
.iw-doc-editor__group {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.iw-doc-editor__tabs {
  display: inline-flex;
  padding: 2px;
  border-radius: 8px;
  background: var(--wui-color-surface-control, rgba(127, 127, 127, 0.12));
  gap: 2px;
}
.iw-doc-editor__tab {
  border: 0;
  background: transparent;
  color: var(--wui-color-text-secondary, inherit);
  font-size: 13px;
  line-height: 1.4;
  padding: 4px 10px;
  border-radius: 6px;
  cursor: pointer;
}
.iw-doc-editor__tab[aria-pressed="true"] {
  background: var(--wui-color-surface, #fff);
  color: var(--wui-color-text, inherit);
  font-weight: 500;
}
.iw-doc-editor__badge {
  font-size: 12px;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--wui-color-warning-subtle, rgba(234, 179, 8, 0.16));
  color: var(--wui-color-warning-text, #a16207);
}
.iw-doc-editor__btn {
  border: 1px solid var(--wui-color-border, rgba(127, 127, 127, 0.3));
  background: var(--wui-color-surface, transparent);
  color: var(--wui-color-text, inherit);
  font-size: 13px;
  line-height: 1.4;
  padding: 4px 12px;
  border-radius: 6px;
  cursor: pointer;
}
.iw-doc-editor__btn--primary {
  background: var(--wui-color-accent, #2563eb);
  border-color: var(--wui-color-accent, #2563eb);
  color: var(--wui-color-on-accent, #fff);
}
.iw-doc-editor__btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.iw-doc-editor__banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 16px;
  font-size: 13px;
  background: var(--wui-color-danger-subtle, rgba(239, 68, 68, 0.12));
  color: var(--wui-color-danger-text, #b91c1c);
  border-bottom: 1px solid var(--wui-color-border, rgba(127, 127, 127, 0.2));
}
.iw-doc-editor__body {
  flex: 1;
  min-height: 0;
  overflow: auto;
  display: flex;
  flex-direction: column;
}
.iw-doc-editor__pre {
  margin: 0;
  padding: 20px 24px 72px;
  white-space: pre-wrap;
  word-break: break-word;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 13px;
  line-height: 1.7;
}
.iw-doc-editor__textarea {
  flex: 1;
  width: 100%;
  min-height: 0;
  resize: none;
  border: 0;
  outline: none;
  padding: 20px 24px 72px;
  background: transparent;
  color: inherit;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 13px;
  line-height: 1.7;
  box-sizing: border-box;
}
.iw-doc-editor__state {
  padding: 32px 24px;
  font-size: 14px;
  color: var(--wui-color-text-secondary, inherit);
}
`
  document.head.appendChild(style)
}

export function mount(container: HTMLElement, initialHost: ExtensionHost): ExtensionMountHandle {
  ensureStyles()

  let host = initialHost
  let mode: 'read' | 'edit' = 'read'
  let loading = true
  let saving = false
  let loadError = ''
  let conflictError = false
  let savedContent = ''
  let draftContent = ''
  let revision = ''
  let lineEnding = '\n'
  let hasBOM = false
  let loadSeq = 0
  let unmounted = false

  const root = document.createElement('div')
  root.className = 'iw-doc-editor'
  root.dataset.extensionId = 'builtin.document-editor'

  const bar = document.createElement('div')
  bar.className = 'iw-doc-editor__bar'

  const leftGroup = document.createElement('div')
  leftGroup.className = 'iw-doc-editor__group'

  const tabs = document.createElement('div')
  tabs.className = 'iw-doc-editor__tabs'
  tabs.setAttribute('role', 'group')

  const readBtn = document.createElement('button')
  readBtn.type = 'button'
  readBtn.className = 'iw-doc-editor__tab'

  const editBtn = document.createElement('button')
  editBtn.type = 'button'
  editBtn.className = 'iw-doc-editor__tab'

  const dirtyBadge = document.createElement('span')
  dirtyBadge.className = 'iw-doc-editor__badge'
  dirtyBadge.hidden = true

  tabs.append(readBtn, editBtn)
  leftGroup.append(tabs, dirtyBadge)

  const rightGroup = document.createElement('div')
  rightGroup.className = 'iw-doc-editor__group'

  const discardBtn = document.createElement('button')
  discardBtn.type = 'button'
  discardBtn.className = 'iw-doc-editor__btn'

  const saveBtn = document.createElement('button')
  saveBtn.type = 'button'
  saveBtn.className = 'iw-doc-editor__btn iw-doc-editor__btn--primary'

  rightGroup.append(discardBtn, saveBtn)
  bar.append(leftGroup, rightGroup)

  const banner = document.createElement('div')
  banner.className = 'iw-doc-editor__banner'
  banner.hidden = true
  const bannerText = document.createElement('span')
  const reloadBtn = document.createElement('button')
  reloadBtn.type = 'button'
  reloadBtn.className = 'iw-doc-editor__btn'
  banner.append(bannerText, reloadBtn)

  const body = document.createElement('div')
  body.className = 'iw-doc-editor__body'

  const stateEl = document.createElement('div')
  stateEl.className = 'iw-doc-editor__state'

  const preEl = document.createElement('pre')
  preEl.className = 'iw-doc-editor__pre'

  const textareaEl = document.createElement('textarea')
  textareaEl.className = 'iw-doc-editor__textarea'
  textareaEl.spellcheck = false

  body.append(stateEl, preEl, textareaEl)
  root.append(bar, banner, body)
  container.replaceChildren(root)

  const isDirty = () => draftContent !== savedContent

  const syncDirty = () => {
    host.setDirty(isDirty())
  }

  const render = () => {
    if (unmounted) return
    const labels = getLabels(host.context.locale)
    const dirty = isDirty()

    readBtn.textContent = labels.read
    readBtn.setAttribute('aria-pressed', String(mode === 'read'))
    editBtn.textContent = labels.edit
    editBtn.setAttribute('aria-pressed', String(mode === 'edit'))
    editBtn.disabled = loading || Boolean(loadError) || !host.context.resource?.available

    dirtyBadge.textContent = labels.unsaved
    dirtyBadge.hidden = !dirty

    const isReadonly = Boolean(host.readonly)
    textareaEl.readOnly = isReadonly

    discardBtn.textContent = labels.discard
    discardBtn.hidden = mode !== 'edit'
    discardBtn.disabled = isReadonly || !dirty || saving

    saveBtn.textContent = saving ? labels.saving : labels.save
    saveBtn.hidden = mode !== 'edit'
    saveBtn.disabled = isReadonly || !dirty || saving || conflictError

    banner.hidden = !conflictError
    bannerText.textContent = labels.conflictMessage
    reloadBtn.textContent = labels.reload
    reloadBtn.disabled = isReadonly || saving

    textareaEl.placeholder = labels.emptyPlaceholder

    if (loading) {
      stateEl.hidden = false
      stateEl.textContent = labels.loading
      preEl.hidden = true
      textareaEl.hidden = true
      return
    }

    if (loadError) {
      stateEl.hidden = false
      stateEl.textContent = loadError
      preEl.hidden = true
      textareaEl.hidden = true
      return
    }

    stateEl.hidden = true
    if (mode === 'edit') {
      preEl.hidden = true
      textareaEl.hidden = false
      if (textareaEl.value !== draftContent) {
        textareaEl.value = draftContent
      }
    } else {
      textareaEl.hidden = true
      preEl.hidden = false
      preEl.textContent = draftContent
    }
  }

  const loadDocument = async () => {
    const seq = ++loadSeq
    const resource = host.context.resource
    const labels = getLabels(host.context.locale)
    loading = true
    loadError = ''
    conflictError = false
    render()

    if (!resource || !resource.available) {
      loading = false
      loadError = labels.unavailable
      syncDirty()
      render()
      return
    }

    try {
      const doc = await host.fs.readText(resource.id, resource.sourceId)
      if (unmounted || host.signal.aborted || seq !== loadSeq) return
      savedContent = doc.content
      draftContent = doc.content
      revision = doc.revision
      lineEnding = doc.lineEnding || '\n'
      hasBOM = Boolean(doc.hasBOM)
      loading = false
      syncDirty()
      render()
    } catch (error) {
      if (unmounted || host.signal.aborted || seq !== loadSeq) return
      loading = false
      loadError = error instanceof Error ? error.message : String(error)
      syncDirty()
      render()
    }
  }

  const saveDocument = async () => {
    const resource = host.context.resource
    if (!resource || host.readonly || saving || !isDirty() || conflictError) return
    const labels = getLabels(host.context.locale)
    const contentToSave = draftContent
    saving = true
    render()

    try {
      const result = await host.fs.writeText(resource.id, contentToSave, revision, {
        sourceId: resource.sourceId,
        lineEnding,
        hasBOM
      })
      if (unmounted || host.signal.aborted) return
      savedContent = contentToSave
      revision = result.revision
      saving = false
      conflictError = false
      syncDirty()
      host.onSaved?.({
        resourceId: resource.id,
        revision: result.revision,
        sizeBytes: result.sizeBytes
      })
      host.ui.toast(labels.savedToast, 'success')
      render()
    } catch (error) {
      if (unmounted || host.signal.aborted) return
      saving = false
      const msg = error instanceof Error ? error.message : String(error)
      if (msg.toLowerCase().includes('conflict') || msg.toLowerCase().includes('revision')) {
        conflictError = true
      } else {
        host.ui.toast(`${labels.saveFailedToast}: ${msg}`, 'error')
      }
      render()
    }
  }

  const onReadClick = () => {
    if (mode === 'read') return
    mode = 'read'
    render()
  }

  const onEditClick = () => {
    if (mode === 'edit' || editBtn.disabled) return
    mode = 'edit'
    render()
    textareaEl.focus()
  }

  const onInput = () => {
    if (host.readonly) {
      textareaEl.value = draftContent
      return
    }
    draftContent = textareaEl.value
    syncDirty()
    render()
  }

  const discardChanges = async () => {
    if (host.readonly || !isDirty() || saving) return
    const labels = getLabels(host.context.locale)
    const ok = await host.ui.confirm({
      title: labels.discardTitle,
      message: labels.discardMessage
    })
    if (!ok || unmounted || host.readonly) return
    draftContent = savedContent
    conflictError = false
    syncDirty()
    render()
  }

  const onDiscardClick = () => {
    void discardChanges()
  }

  const onSaveClick = () => {
    void saveDocument()
  }

  const onReloadClick = () => {
    void loadDocument()
  }

  const onKeydown = (event: KeyboardEvent) => {
    if (mode !== 'edit' || host.readonly) return
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
      event.preventDefault()
      void saveDocument()
    }
  }

  readBtn.addEventListener('click', onReadClick)
  editBtn.addEventListener('click', onEditClick)
  textareaEl.addEventListener('input', onInput)
  discardBtn.addEventListener('click', onDiscardClick)
  saveBtn.addEventListener('click', onSaveClick)
  reloadBtn.addEventListener('click', onReloadClick)
  root.addEventListener('keydown', onKeydown)

  void loadDocument()

  return {
    update(nextHost: ExtensionHost) {
      const prevResourceId = host.context.resource?.id
      const prevSourceId = host.context.resource?.sourceId
      host = nextHost
      if (nextHost.context.resource?.id !== prevResourceId || nextHost.context.resource?.sourceId !== prevSourceId) {
        mode = 'read'
        void loadDocument()
      } else {
        render()
      }
    },
    unmount() {
      unmounted = true
      host.setDirty(false)
      readBtn.removeEventListener('click', onReadClick)
      editBtn.removeEventListener('click', onEditClick)
      textareaEl.removeEventListener('input', onInput)
      discardBtn.removeEventListener('click', onDiscardClick)
      saveBtn.removeEventListener('click', onSaveClick)
      reloadBtn.removeEventListener('click', onReloadClick)
      root.removeEventListener('keydown', onKeydown)
      root.remove()
    }
  }
}

export default mount
