import { describe, expect, it } from 'vite-plus/test'

import { ResourceKind } from '../../../../interweave/frontend/bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import { createInitialDemoResources } from '../resources'

const ORIGIN = 'https://cdn.greypan.com'

describe('demo resource media urls', () => {
  it('serves gallery thumbnails through Cloudflare Images and keeps original media urls', () => {
    const resources = createInitialDemoResources()
    const imageSources = resources
      .filter(resource => resource.kind === ResourceKind.ResourceKindImage)
      .flatMap(resource => resource.sources)
    const originalUrls = new Set(imageSources.map(source => source.media_url))

    expect(originalUrls.size).toBe(14)
    for (const source of imageSources) {
      expect(source.media_url).toMatch(new RegExp(`^${ORIGIN}/interweave/samples/[^/]+\\.webp$`))
      expect(source.thumbnail_url).toMatch(
        new RegExp(`^${ORIGIN}/cdn-cgi/image/width=800,quality=95,format=webp/interweave/samples/[^/]+\\.webp$`)
      )
    }

    const allThumbnails = resources.flatMap(resource => resource.sources.map(source => source.thumbnail_url))
    for (const thumbnail of allThumbnails) {
      if (!thumbnail) continue
      expect(new URL(thumbnail).pathname.startsWith('/cdn-cgi/image/')).toBe(true)
      expect(thumbnail).toMatch(
        new RegExp(`^${ORIGIN}/cdn-cgi/image/width=800,quality=95,format=webp/interweave/samples/[^/]+\\.webp$`)
      )
    }
  })
})
