import { fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it } from 'vite-plus/test'
import { createApp, h } from 'vue'

import type { ResourceView } from '@/stores/library'

import { ResourceKind } from '../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import ResourceRow from '../index.vue'

function mountResourceRow(resource: ResourceView) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const app = createApp({
    render: () =>
      h(ResourceRow, {
        resource,
        index: 0,
        total: 1,
        mediaUrl: null,
        thumbnailUrl: null,
        active: false,
        checked: false,
        checkedAbove: false,
        checkedBelow: false,
        selectionMode: false,
        editingNameKey: null,
        editorRef: () => {},
        tabbable: true
      })
  })
  app.mount(host)
  return {
    host,
    cleanup: () => {
      app.unmount()
      host.remove()
    }
  }
}

describe('ResourceRow metadata row', () => {
  it('在底部灰字元数据行展示资源类型并与来源、扩展名、大小、时间正确分隔', () => {
    const resource = fromPartial<ResourceView>({
      id: 'res-audio-1',
      title: '童话镇.mp3',
      kind: ResourceKind.ResourceKindAudio,
      available: true,
      sizeBytes: 10 * 1024 * 1024,
      createdAt: Date.UTC(2026, 5, 1, 12, 0, 0),
      tags: [],
      preferred: {
        id: 'src-1',
        type: 'file',
        location: '/music/童话镇.mp3',
        available: true,
        isPreferred: true
      },
      sources: [
        {
          id: 'src-1',
          type: 'file',
          location: '/music/童话镇.mp3',
          available: true,
          isPreferred: true
        }
      ]
    })

    const { host, cleanup } = mountResourceRow(resource)
    try {
      const text = host.textContent ?? ''
      expect(text).toContain('本地文件')
      expect(text).toContain('音乐')
      expect(text).toContain('MP3')
      expect(text).toContain('10 MB')
      expect(text).not.toMatch(/·\s*·/)
    } finally {
      cleanup()
    }
  })

  it('缺少来源时仍展示资源类型且不产生悬空分隔符', () => {
    const resource = fromPartial<ResourceView>({
      id: 'res-video-empty',
      title: '未绑定来源的视频',
      kind: ResourceKind.ResourceKindVideo,
      available: false,
      sizeBytes: 0,
      createdAt: Date.UTC(2026, 5, 1, 12, 0, 0),
      tags: [],
      preferred: null,
      sources: []
    })

    const { host, cleanup } = mountResourceRow(resource)
    try {
      const metaRow = host.querySelector('.text-xs.text-\\(--wui-color-text-secondary\\)')
      const text = (metaRow?.textContent ?? '').trim()
      expect(text).toContain('视频')
      expect(text.startsWith('·')).toBe(false)
      expect(text).not.toMatch(/·\s*·/)
    } finally {
      cleanup()
    }
  })
})
