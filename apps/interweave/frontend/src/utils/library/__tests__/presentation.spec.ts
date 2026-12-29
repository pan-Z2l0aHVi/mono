import { cooliconsBoxOffRound, cooliconsBoxTaped } from '@greypan/icons/coolicons'
import { fluentFolder24Filled, fluentMusicNoteOff220Regular } from '@greypan/icons/fluent'
import { hugeiconsFileNotFound, hugeiconsLicenseNo, hugeiconsNoInternet } from '@greypan/icons/hugeicons'
import { iconParkOutlineMacFinder } from '@greypan/icons/icon-park-outline'
import { tablerMovieOff } from '@greypan/icons/tabler'
import { vadivamImage, vadivamImageOff } from '@greypan/icons/vadivam'
import { describe, expect, it, vi } from 'vite-plus/test'

import {
  ResourceKind,
  TagColor
} from '../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import { MAP_PALETTES } from '../../map-engine/palette'
import {
  DEFAULT_TAG_CLASS,
  DEFAULT_TAG_ICON_CLASS,
  fileExtension,
  fileManagerIcon,
  fileManagerLabel,
  formatDate,
  formatSize,
  inferResourceKindFromPath,
  inferResourceKindFromURL,
  resourceIcon,
  resourceKindClass,
  resourceKindLabel,
  unavailableResourceIcon,
  tagClass,
  tagIconClass,
  formatBatchTimeEstimate,
  suggestedDownloadFilename
} from '../presentation'

describe('library presentation', () => {
  it('失效资源按类型选择图标，未知文件回退到文件未找到', () => {
    expect(resourceIcon(ResourceKind.ResourceKindImage)).toBe(vadivamImage)
    expect(unavailableResourceIcon(ResourceKind.ResourceKindImage)).toBe(vadivamImageOff)
    expect(unavailableResourceIcon(ResourceKind.ResourceKindVideo)).toBe(tablerMovieOff)
    expect(unavailableResourceIcon(ResourceKind.ResourceKindAudio)).toBe(fluentMusicNoteOff220Regular)
    expect(unavailableResourceIcon(ResourceKind.ResourceKindDocument)).toBe(hugeiconsLicenseNo)
    expect(unavailableResourceIcon(ResourceKind.ResourceKindArchive)).toBe(cooliconsBoxOffRound)
    expect(unavailableResourceIcon(ResourceKind.ResourceKindWeb)).toBe(hugeiconsNoInternet)
    expect(unavailableResourceIcon(ResourceKind.ResourceKindFile)).toBe(hugeiconsFileNotFound)
  })
  it('根据原生平台显示访达或 Windows 文件资源管理器图标与名称', () => {
    try {
      vi.stubGlobal('_wails', { environment: { OS: 'darwin' } })
      expect(fileManagerLabel()).toBe('在访达中打开')
      expect(fileManagerIcon()).toBe(iconParkOutlineMacFinder)
      vi.stubGlobal('_wails', { environment: { OS: 'windows' } })
      expect(fileManagerLabel()).toBe('在文件资源管理器中打开')
      expect(fileManagerIcon()).toBe(fluentFolder24Filled)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('按本地日历格式化秒和毫秒，跨月的昨天仍显示相对时间', () => {
    vi.useFakeTimers()
    try {
      vi.setSystemTime(new Date(2026, 10, 1, 14, 0))
      const today = new Date(2026, 10, 1, 10, 30).getTime()
      const yesterday = new Date(2026, 9, 31, 23, 5).getTime()
      const twoDaysAgo = new Date(2026, 9, 30, 15, 31).getTime()
      const older = new Date(2026, 9, 29, 12, 0).getTime()
      expect(formatDate(today)).toBe('今天上午 10:30')
      expect(formatDate(today / 1000)).toBe('今天上午 10:30')
      expect(formatDate(yesterday)).toBe('昨天下午 11:05')
      expect(formatDate(twoDaysAgo)).toBe('前天下午 3:31')
      expect(formatDate(older)).toBe('2026-10-29')
      expect(formatDate(Number.NaN)).toBe('未知时间')
      expect(formatDate(0)).toBe('未知时间')
    } finally {
      vi.useRealTimers()
    }
  })

  it('size_bytes 按 KB/MB 格式化并保留一位小数', () => {
    expect(formatSize(18 * 1024)).toBe('18 KB')
    expect(formatSize(2_500_000)).toBe('2.4 MB')
    expect(formatSize(163_577_856)).toBe('156 MB')
  })

  it('缺失、负数或非有限 size 不生成展示文本', () => {
    expect(formatSize(null)).toBeNull()
    expect(formatSize(-1)).toBeNull()
    expect(formatSize(Number.NaN)).toBeNull()
    expect(formatSize(Number.POSITIVE_INFINITY)).toBeNull()
  })

  it('生成 kind 使用对应 icon 与标签，旧 DTO 的 unknown 使用稳定 fallback', () => {
    expect(resourceKindLabel(ResourceKind.ResourceKindImage)).toBe('图像')
    expect(resourceKindLabel(ResourceKind.ResourceKindVideo)).toBe('视频')
    expect(resourceKindLabel(ResourceKind.ResourceKindAudio)).toBe('音乐')
    expect(resourceKindLabel(ResourceKind.ResourceKindArchive)).toBe('压缩包')
    expect(resourceIcon(ResourceKind.ResourceKindArchive)).toBe(cooliconsBoxTaped)
    expect(inferResourceKindFromPath('/tmp/release.tar.gz')).toBe(ResourceKind.ResourceKindArchive)
    expect(inferResourceKindFromPath('/tmp/backup.7z')).toBe(ResourceKind.ResourceKindArchive)
    expect(inferResourceKindFromPath('/tmp/bundle.zip')).toBe(ResourceKind.ResourceKindArchive)
    expect(inferResourceKindFromPath('/tmp/orbit-solver.ts')).toBe(ResourceKind.ResourceKindJSON)
    expect(inferResourceKindFromPath('/tmp/http_server.go')).toBe(ResourceKind.ResourceKindJSON)
    expect(inferResourceKindFromPath('/tmp/orbit_analyzer.py')).toBe(ResourceKind.ResourceKindJSON)
    expect(resourceKindLabel(ResourceKind.ResourceKindJSON)).toBe('源码')
    expect(resourceKindLabel('unknown')).toBe('其他')
    expect(resourceIcon('unknown')).toBe(resourceIcon(ResourceKind.ResourceKindFile))
  })

  it('每个已知 ResourceKind 都映射到互不重复的语义底色并与 map-engine 调色板对齐，unknown/原型键回退中性档', () => {
    const knownKinds = Object.values(ResourceKind).filter(value => value !== ResourceKind.$zero)
    const fallbackClass = resourceKindClass('unknown')
    const classes = knownKinds.map(kind => resourceKindClass(kind))
    for (const [index, kind] of knownKinds.entries()) {
      const cls = classes[index]
      expect(cls, `${kind} 应具备独立语义底色`).not.toBe(fallbackClass)
      expect(cls).toContain(`bg-[${MAP_PALETTES.light.kinds[kind]!.fill}]`)
      expect(cls).toContain(`dark:bg-[${MAP_PALETTES.dark.kinds[kind]!.fill}]`)
    }
    expect(new Set(classes).size).toBe(knownKinds.length)
    expect(resourceKindClass('constructor' as ResourceKind)).toBe(fallbackClass)
  })

  it('闭集内每个颜色都映射到非空中性档的 chip', () => {
    // 具体色值属于视觉回归（浏览器取证），这里只守住「每个已登记颜色都有 chip、
    // 且都不会静默退到中性档」——退档意味着两种颜色看起来一样，用户无从分辨。
    const real = Object.values(TagColor).filter(value => value !== TagColor.$zero)
    expect(real.length).toBeGreaterThan(0)
    for (const color of real) {
      expect(tagClass(color), `${color} 应有自己的 chip，且不退到中性档`).not.toBe(DEFAULT_TAG_CLASS)
    }
  })

  it('缺色与闭集外的意外值都退到中性档，而不是留下无色 chip', () => {
    expect(tagClass(TagColor.$zero)).toBe(DEFAULT_TAG_CLASS)
    expect(tagClass('')).toBe(DEFAULT_TAG_CLASS)
    expect(tagClass(null)).toBe(DEFAULT_TAG_CLASS)
    expect(tagClass(undefined)).toBe(DEFAULT_TAG_CLASS)
    expect(tagClass('chartreuse')).toBe(DEFAULT_TAG_CLASS)
  })

  it('Object.prototype 上的键不被当成已登记的颜色', () => {
    // TAG_COLOR_CLASSES 继承着 Object.prototype，这些键取出来是真值（函数/对象），
    // 「取到 falsy 才兜底」的实现会把它们原样返回，函数泄漏进 :class 绑定。
    // 所以除了比值，还要断言返回的确实是字符串。
    const prototypeKeys = [
      'constructor',
      'toString',
      'valueOf',
      'hasOwnProperty',
      'isPrototypeOf',
      'propertyIsEnumerable',
      'toLocaleString',
      '__proto__',
      '__defineGetter__',
      '__defineSetter__',
      '__lookupGetter__',
      '__lookupSetter__'
    ]
    for (const key of prototypeKeys) {
      const className = tagClass(key)
      expect(className, `${key} 应退到中性档`).toBe(DEFAULT_TAG_CLASS)
      expect(typeof className, `${key} 不应泄漏非字符串`).toBe('string')
    }
  })

  it('不同颜色 key 映射到不同 chip，不会因复制粘贴塌成同一个颜色', () => {
    const real = Object.values(TagColor).filter(color => color !== TagColor.$zero)
    const classes = real.map(color => tagClass(color))
    expect(new Set(classes).size).toBe(real.length)
  })

  it('tagIconClass 为闭集内每个颜色返回独立的前景色类，缺色/非法值/原型键回退中性档', () => {
    const real = Object.values(TagColor).filter(color => color !== TagColor.$zero)
    expect(real.length).toBeGreaterThan(0)
    const iconClasses = real.map(color => tagIconClass(color))
    for (const color of real) {
      expect(tagIconClass(color), `${color} 应有独立的图标色，且不退到中性档`).not.toBe(DEFAULT_TAG_ICON_CLASS)
    }
    expect(new Set(iconClasses).size).toBe(real.length)

    expect(tagIconClass(TagColor.$zero)).toBe(DEFAULT_TAG_ICON_CLASS)
    expect(tagIconClass('')).toBe(DEFAULT_TAG_ICON_CLASS)
    expect(tagIconClass(null)).toBe(DEFAULT_TAG_ICON_CLASS)
    expect(tagIconClass(undefined)).toBe(DEFAULT_TAG_ICON_CLASS)
    expect(tagIconClass('chartreuse')).toBe(DEFAULT_TAG_ICON_CLASS)
    expect(tagIconClass('constructor')).toBe(DEFAULT_TAG_ICON_CLASS)
    expect(tagIconClass('toString')).toBe(DEFAULT_TAG_ICON_CLASS)
    expect(tagIconClass('__proto__')).toBe(DEFAULT_TAG_ICON_CLASS)
  })
  it('suggestedDownloadFilename 能从 URL 查询参数 fm/format/ext 补齐无扩展名远端资源后缀', () => {
    const mkSource = (location: string) => ({
      id: 'src-1',
      type: 'url' as const,
      location,
      available: true,
      isPreferred: true,
      orderIndex: 0,
      mediaUrl: null,
      thumbnailUrl: null,
      metadata: null
    })
    const mkRes = (title: string, location: string) => {
      const source = mkSource(location)
      return {
        id: 'res-1',
        title,
        note: '',
        createdAt: 0,
        updatedAt: 0,
        sources: [source],
        preferred: source,
        tags: [],
        tagNames: [],
        available: true,
        kind: ResourceKind.ResourceKindImage,
        sizeBytes: null
      }
    }
    const twimg = mkRes('tweet-photo', 'https://pbs.twimg.com/media/AbCdEf?format=jpg&name=large')
    expect(suggestedDownloadFilename(twimg, twimg.preferred!)).toBe('tweet-photo.jpg')

    const unsplash = mkRes('mountain', 'https://images.unsplash.com/photo-12345?auto=format&fm=webp')
    expect(suggestedDownloadFilename(unsplash, unsplash.preferred!)).toBe('mountain.webp')

    const custom = mkRes('', 'https://cdn.example.com/assets/9981?ext=png')
    expect(suggestedDownloadFilename(custom, custom.preferred!)).toBe('9981.png')

    // 域名回退标题（.com）与版本号/清晰度（.1080p）不应被误判为文件扩展名，尾斜杠 .mp4/ 路径应补齐 .mp4
    const domainVideo = mkRes(
      'video.example.com',
      'https://video.example.com/get_file/58/hash/4775000/4775540/4775540_1080p.mp4/?v-acctoken=redacted&rnd=123'
    )
    expect(suggestedDownloadFilename(domainVideo, domainVideo.preferred!)).toBe('video.example.com.mp4')

    const dottedTitle = mkRes('clip.1080p', 'https://video.example.com/get_file/58/hash/4775540_1080p.mp4/?rnd=123')
    expect(suggestedDownloadFilename(dottedTitle, dottedTitle.preferred!)).toBe('clip.1080p.mp4')
  })

  it('formatBatchTimeEstimate 低于 10 秒不提示，达到阈值按秒/分钟估算', () => {
    expect(formatBatchTimeEstimate(0)).toBeNull()
    expect(formatBatchTimeEstimate(20)).toBeNull()
    expect(formatBatchTimeEstimate(499)).toBeNull()
    expect(formatBatchTimeEstimate(500)).toBe('预计需要约 10 秒')
    expect(formatBatchTimeEstimate(1000)).toBe('预计需要约 20 秒')
    expect(formatBatchTimeEstimate(5878)).toBe('预计需要约 2 分钟')
  })

  it('fileExtension 剥离 URL query/hash，避免把超长参数当成扩展名', () => {
    expect(
      fileExtension(
        'https://cdn.example.com/media/clip.mp4?acctoken=ZMU4YJRMOTDMOTKXN2ZIZDLJNDAZM2VMOTYZN2VINGEXNWM0#t=10'
      )
    ).toBe('MP4')
    expect(fileExtension('https://api.example.com/stream?file=video.mp4&acctoken=ZMU4YJRMOTDMOTKXN2ZIZDLJNDAZ')).toBe(
      ''
    )
    expect(fileExtension('https://greypan.com/mono/react-web-ui-demo/components/dropdown')).toBe('')
    expect(fileExtension('https://example.com')).toBe('')
    expect(fileExtension('/Users/demo/archive/movie.mkv')).toBe('MKV')
    expect(fileExtension('C:\\Media\\photo.webp')).toBe('WEBP')
    expect(fileExtension('/Users/demo/.gitignore')).toBe('')
    expect(fileExtension('/Users/demo/trailing.')).toBe('')
  })

  it('inferResourceKindFromURL 识别图片/视频/音频/压缩包直链，其余保持 web', () => {
    expect(
      inferResourceKindFromURL(
        'https://archive.apache.org/dist/tomcat/tomcat-10/v10.1.34/bin/apache-tomcat-10.1.34.zip'
      )
    ).toBe(ResourceKind.ResourceKindArchive)
    expect(inferResourceKindFromURL('https://cdn.example.com/releases/app.tar.gz?dl=1')).toBe(
      ResourceKind.ResourceKindArchive
    )
    expect(inferResourceKindFromURL('https://cdn.example.com/clips/demo.mp4')).toBe(ResourceKind.ResourceKindVideo)
    expect(inferResourceKindFromURL('https://cdn.example.com/tracks/song.mp3')).toBe(ResourceKind.ResourceKindAudio)
    expect(inferResourceKindFromURL('https://cdn.example.com/pics/photo.webp')).toBe(ResourceKind.ResourceKindImage)
    expect(inferResourceKindFromURL('https://example.com/data.json')).toBe(ResourceKind.ResourceKindWeb)
    expect(inferResourceKindFromURL('https://example.com/docs/intro')).toBe(ResourceKind.ResourceKindWeb)
    expect(inferResourceKindFromURL('not-a-valid-url')).toBe(ResourceKind.ResourceKindWeb)
  })
})
