import { createSectionHashController } from '@greypan/browser-kit/section-hash'

const root = document.createElement('div')
root.style.cssText = 'font-family: system-ui, sans-serif; padding: 12px; display: grid; gap: 12px;'

const status = document.createElement('div')
status.style.cssText =
  'position: sticky; top: 0; padding: 8px 12px; border-radius: 8px; background: var(--wui-color-surface, #f5f5f5); border: 1px solid var(--wui-color-border, #ddd); font-size: 13px;'
status.textContent = 'Active section: (none)'

const actions = document.createElement('div')
actions.style.cssText = 'display: flex; gap: 8px; flex-wrap: wrap;'

const sectionsWrap = document.createElement('div')
sectionsWrap.style.cssText = 'display: grid; gap: 12px;'

const ids = ['overview', 'install', 'usage']
for (const id of ids) {
  const btn = document.createElement('button')
  btn.textContent = `Jump to #${id}`
  btn.onclick = () => {
    window.location.hash = `#${id}`
  }
  actions.appendChild(btn)

  const section = document.createElement('section')
  section.id = id
  section.style.cssText =
    'min-height: 220px; padding: 16px; border-radius: 10px; border: 1px dashed var(--wui-color-border, #ccc);'
  section.innerHTML = `<h2 style="margin:0 0 8px">#${id}</h2><p style="margin:0;opacity:.75">Scroll or click a button above to test anchor alignment and hash sync.</p>`
  sectionsWrap.appendChild(section)
}

root.append(status, actions, sectionsWrap)
document.body.appendChild(root)

const controller = createSectionHashController({
  getContainer: () => sectionsWrap,
  selector: 'section[id]',
  scrollMargin: 48,
  onSectionCommit: id => {
    status.textContent = `Active section: ${id ? `#${id}` : '(top)'}`
  }
})

controller.start()
