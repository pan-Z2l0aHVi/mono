import { buildCloudflareImageUrl, buildR2AssetUrl, DEFAULT_CDN_ORIGIN } from '@greypan/asset-cdn'

import type {
  ResourceDTO,
  SourceDTO,
  TagDTO
} from '../../../interweave/frontend/bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service'
import {
  IngestionOrigin,
  ResourceKind,
  SourceType,
  TagColor
} from '../../../interweave/frontend/bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import type { ResolvedLocale } from '../runtime/settings'

export function resolveSampleUrl(relativePath: string): string {
  const base =
    typeof window !== 'undefined'
      ? new URL(import.meta.env.BASE_URL ?? './', window.location.href)
      : new URL('https://demo.local/')
  return new URL(relativePath, base).href
}

const DEFAULT_NOW_SEC = Math.floor(Date.now() / 1000)
const MIN = 60
const HOUR = 3600
const DAY = 86400
const SAMPLE_KEY_PREFIX = 'interweave/samples/'

// Self-hosted on Cloudflare R2 (greypan/interweave/), compressed for fast demo playback & proxied via cdn.greypan.com
const PUBLIC_MEDIA = {
  videoFlower: 'https://cdn.greypan.com/interweave/flower.mp4',
  videoCoast: 'https://cdn.greypan.com/interweave/coast.mp4',
  videoValley: 'https://cdn.greypan.com/interweave/valley.mp4',
  videoWild: 'https://cdn.greypan.com/interweave/wild.mp4',
  audioForestBirds: 'https://cdn.greypan.com/interweave/forest-birds.mp3',
  audioRainWindow: 'https://cdn.greypan.com/interweave/rain-window.mp3',
  audioAmbientTrack: 'https://cdn.greypan.com/interweave/ambient-track.mp3'
} as const

interface TagSeed {
  readonly id: string
  readonly color: TagColor
  readonly ageSec: number
  readonly names: Readonly<Record<ResolvedLocale, string>>
}

type TagKey = keyof typeof TAG_SEEDS

interface SourceSeed {
  readonly id: string
  readonly type: SourceType
  readonly location: string
  readonly sampleFile?: string | Readonly<Record<ResolvedLocale, string>>
  readonly mediaUrl?: string
  readonly thumbnailFile?: string
  readonly isPreferred?: boolean
  readonly width?: number
  readonly height?: number
  readonly durationMs?: number
}

interface ResourceSeed {
  readonly id: string
  readonly kind: ResourceKind
  readonly sizeBytes: number | null
  readonly ageSec: number
  readonly copy: Readonly<Record<ResolvedLocale, { readonly title: string; readonly note: string }>>
  readonly tags: readonly TagKey[]
  readonly sources: readonly SourceSeed[]
}

/**
 * 错落有致的星系拓扑：大中小星团自然混排，覆盖自然风光、野生动物、声景音乐、设计视觉与工程笔记，
 * 外加 4 颗无标签外环彗星。保留 tag-design 与 tag-visual 桥接关系以兼容星图测试。
 */
const TAG_SEEDS = {
  // 大星团 A：自然摄影 · 野生动物 · 光影构图（视觉灵感 & 设计系统桥接）
  nature: {
    id: 'tag-nature',
    color: TagColor.TagColorEmerald,
    ageSec: 46 * DAY,
    names: { 'zh-CN': '山川自然', en: 'Nature' }
  },
  wildlife: {
    id: 'tag-wildlife',
    color: TagColor.TagColorAmber,
    ageSec: 41 * DAY,
    names: { 'zh-CN': '野生动物', en: 'Wildlife' }
  },
  visual: {
    id: 'tag-visual',
    color: TagColor.TagColorPurple,
    ageSec: 38 * DAY,
    names: { 'zh-CN': '视觉灵感', en: 'Visual Inspiration' }
  },
  design: {
    id: 'tag-design',
    color: TagColor.TagColorBlue,
    ageSec: 35 * DAY,
    names: { 'zh-CN': '设计系统', en: 'Design System' }
  },
  // 中星团 B：海岸与极光 · 延时影像
  coast: {
    id: 'tag-coast',
    color: TagColor.TagColorCyan,
    ageSec: 31 * DAY,
    names: { 'zh-CN': '海岸极光', en: 'Coast & Aurora' }
  },
  footage: {
    id: 'tag-footage',
    color: TagColor.TagColorTeal,
    ageSec: 29 * DAY,
    names: { 'zh-CN': '自然影像', en: 'Nature Footage' }
  },
  // 中星团 C：田野声景 · 专注音乐
  soundscape: {
    id: 'tag-soundscape',
    color: TagColor.TagColorOrange,
    ageSec: 26 * DAY,
    names: { 'zh-CN': '自然声景', en: 'Soundscape' }
  },
  music: {
    id: 'tag-music',
    color: TagColor.TagColorPink,
    ageSec: 23 * DAY,
    names: { 'zh-CN': '专注器乐', en: 'Focus Music' }
  },
  // 中星团 D：工程手记 · AI 工作流 · MCP 生态
  engineering: {
    id: 'tag-eng',
    color: TagColor.TagColorIndigo,
    ageSec: 19 * DAY,
    names: { 'zh-CN': '工程手记', en: 'Engineering' }
  },
  ai: {
    id: 'tag-ai',
    color: TagColor.TagColorViolet,
    ageSec: 16 * DAY,
    names: { 'zh-CN': 'AI 工作流', en: 'AI Workflows' }
  },
  mcp: {
    id: 'tag-mcp',
    color: TagColor.TagColorSky,
    ageSec: 14 * DAY,
    names: { 'zh-CN': 'MCP 生态', en: 'MCP Ecosystem' }
  },
  // 小星团 E：植物微距
  botany: {
    id: 'tag-botany',
    color: TagColor.TagColorEmerald,
    ageSec: 11 * DAY,
    names: { 'zh-CN': '森林植物', en: 'Botany' }
  },
  // 小星团 F：深度阅读
  reading: {
    id: 'tag-reading',
    color: TagColor.TagColorRed,
    ageSec: 8 * DAY,
    names: { 'zh-CN': '深度阅读', en: 'Deep Reading' }
  }
} as const satisfies Record<string, TagSeed>

// 有意按真实收集时间交错排列（不按标签机械分段），让列表、画廊和星图都呈现自然错落感
const RESOURCE_SEEDS: readonly ResourceSeed[] = [
  {
    id: 'res-alpine-lake',
    kind: ResourceKind.ResourceKindImage,
    sizeBytes: 67584,
    ageSec: 18 * MIN,
    copy: {
      'zh-CN': {
        title: '优胜美地山谷晨雾与镜湖',
        note: '清晨低角度逆光穿透松林薄雾，湖面倒影层次极其克制，适合做宽幅视觉基准。'
      },
      en: {
        title: 'Yosemite Valley Morning Mist & Mirror Lake',
        note: 'Low-angle dawn backlight filtering through pine mist with restrained lake reflections—ideal as a widescreen visual benchmark.'
      }
    },
    tags: ['nature', 'visual', 'design'],
    sources: [
      {
        id: 'src-alpine-lake',
        type: SourceType.SourceTypeFile,
        location: '/Users/demo/Pictures/FieldNotes/alpine-lake.webp',
        sampleFile: 'alpine-lake.webp',
        thumbnailFile: 'alpine-lake.webp',
        width: 960,
        height: 600
      }
    ]
  },
  {
    id: 'res-red-fox',
    kind: ResourceKind.ResourceKindImage,
    sizeBytes: 24576,
    ageSec: 2 * HOUR + 15 * MIN,
    copy: {
      'zh-CN': {
        title: '雪地回眸的赤狐',
        note: '纯白雪原里一抹暖橘皮毛，方构图在画廊里视觉重心非常稳。'
      },
      en: {
        title: 'Red Fox Glancing Back in Snow',
        note: 'A warm splash of orange fur against pure white snow; the square composition holds a steady visual anchor in the gallery.'
      }
    },
    tags: ['wildlife', 'visual'],
    sources: [
      {
        id: 'src-red-fox',
        type: SourceType.SourceTypeFile,
        location: '/Users/demo/Pictures/Wildlife/red-fox.webp',
        sampleFile: 'red-fox.webp',
        thumbnailFile: 'red-fox.webp',
        width: 720,
        height: 720
      }
    ]
  },
  {
    id: 'res-coast-video',
    kind: ResourceKind.ResourceKindVideo,
    sizeBytes: 3432613,
    ageSec: 5 * HOUR + 40 * MIN,
    copy: {
      'zh-CN': {
        title: '海岸浪涌与金色礁石航拍',
        note: '720p 公开航拍片段，浪花拍岸的节奏感非常适合作为自然影像参考。'
      },
      en: {
        title: 'Aerial Coastal Swell & Golden Cliffs',
        note: '720p public aerial footage with rhythmic surf breaking along the shore—great reference for natural motion.'
      }
    },
    tags: ['coast', 'footage'],
    sources: [
      {
        id: 'src-coast-video',
        type: SourceType.SourceTypeURL,
        location: PUBLIC_MEDIA.videoCoast,
        mediaUrl: PUBLIC_MEDIA.videoCoast,
        thumbnailFile: 'ocean-cliffs.webp',
        width: 1280,
        height: 720,
        durationMs: 21120
      }
    ]
  },
  {
    id: 'res-misty-forest',
    kind: ResourceKind.ResourceKindImage,
    sizeBytes: 101376,
    ageSec: 11 * HOUR,
    copy: {
      'zh-CN': {
        title: '雾霭中的针叶古林',
        note: '竖版长焦压缩空间，前后三层松影自然拉开景深。'
      },
      en: {
        title: 'Ancient Conifer Forest in Mist',
        note: 'Vertical telephoto compression separates three layered pine silhouettes with natural atmospheric depth.'
      }
    },
    tags: ['botany'],
    sources: [
      {
        id: 'src-misty-forest',
        type: SourceType.SourceTypeFile,
        location: '/Users/demo/Pictures/FieldNotes/misty-forest.webp',
        sampleFile: 'misty-forest.webp',
        thumbnailFile: 'misty-forest.webp',
        width: 640,
        height: 860
      }
    ]
  },
  {
    id: 'res-forest-birds-audio',
    kind: ResourceKind.ResourceKindAudio,
    sizeBytes: 118900,
    ageSec: 1 * DAY + 3 * HOUR,
    copy: {
      'zh-CN': {
        title: '晨林鸟鸣与微风田野录音',
        note: '干净清透的清晨林间鸟鸣采样，写作或漫游星图时播放很放松。'
      },
      en: {
        title: 'Morning Forest Birdsong & Breeze Field Recording',
        note: 'Crisp early-morning woodland birdsong sample—relaxing to play while writing or exploring the star map.'
      }
    },
    tags: ['soundscape'],
    sources: [
      {
        id: 'src-forest-birds-audio',
        type: SourceType.SourceTypeURL,
        location: PUBLIC_MEDIA.audioForestBirds,
        mediaUrl: PUBLIC_MEDIA.audioForestBirds,
        durationMs: 3666
      }
    ]
  },
  {
    id: 'res-mcp-guide',
    kind: ResourceKind.ResourceKindDocument,
    sizeBytes: 1640,
    ageSec: 1 * DAY + 14 * HOUR,
    copy: {
      'zh-CN': {
        title: '本地 MCP 服务接入与工具清单',
        note: '记录 Streamable HTTP 端点、只读与整理工具边界，供 ChatGPT / Claude / Cursor 接入。'
      },
      en: {
        title: 'Local MCP Server Setup & Tool Catalog',
        note: 'Documents the Streamable HTTP endpoint and read-only vs. organization tool boundaries for ChatGPT, Claude, and Cursor.'
      }
    },
    tags: ['mcp', 'ai', 'engineering'],
    sources: [
      {
        id: 'src-mcp-guide',
        type: SourceType.SourceTypeFile,
        location: '/Users/demo/Notes/ai/mcp-integration.md',
        sampleFile: { 'zh-CN': 'mcp-integration.md', en: 'mcp-integration.en.md' }
      }
    ]
  },
  {
    id: 'res-northern-lights',
    kind: ResourceKind.ResourceKindImage,
    sizeBytes: 40960,
    ageSec: 2 * DAY + 4 * HOUR,
    copy: {
      'zh-CN': {
        title: '冰岛峡湾夜空的极光幕帘',
        note: '16:9 宽幅极光实拍，翡翠绿与深靛夜空的过渡启发了星图暗色模式色板。'
      },
      en: {
        title: 'Aurora Curtain Over an Icelandic Fjord',
        note: '16:9 widescreen aurora capture whose emerald-to-indigo gradient inspired the star map dark palette.'
      }
    },
    tags: ['coast'],
    sources: [
      {
        id: 'src-northern-lights',
        type: SourceType.SourceTypeFile,
        location: '/Users/demo/Pictures/Iceland/northern-lights.webp',
        sampleFile: 'northern-lights.webp',
        thumbnailFile: 'northern-lights.webp',
        width: 960,
        height: 540
      }
    ]
  },
  {
    id: 'res-owl-portrait',
    kind: ResourceKind.ResourceKindImage,
    sizeBytes: 123904,
    ageSec: 2 * DAY + 19 * HOUR,
    copy: {
      'zh-CN': {
        title: '静栖枯枝的林间猫头鹰',
        note: '5:7 竖幅野生动物特写，羽毛纹理细节非常耐看。'
      },
      en: {
        title: 'Woodland Owl Perched on a Bare Branch',
        note: '5:7 vertical wildlife portrait with intricate feather texture.'
      }
    },
    tags: ['wildlife'],
    sources: [
      {
        id: 'src-owl-portrait',
        type: SourceType.SourceTypeFile,
        location: '/Users/demo/Pictures/Wildlife/owl-portrait.webp',
        sampleFile: 'owl-portrait.webp',
        thumbnailFile: 'owl-portrait.webp',
        width: 600,
        height: 840
      }
    ]
  },
  {
    id: 'res-valley-video',
    kind: ResourceKind.ResourceKindVideo,
    sizeBytes: 6023444,
    ageSec: 3 * DAY + 6 * HOUR,
    copy: {
      'zh-CN': {
        title: '晨光漫过雾林山谷航拍',
        note: '缓慢滑翔于云雾松谷之上的高帧率航拍短片。'
      },
      en: {
        title: 'Dawn Light Drifting Over a Misty Valley (Aerial)',
        note: 'High-frame-rate aerial clip gliding slowly above a cloud-filled pine valley.'
      }
    },
    tags: ['footage'],
    sources: [
      {
        id: 'src-valley-video',
        type: SourceType.SourceTypeURL,
        location: PUBLIC_MEDIA.videoValley,
        mediaUrl: PUBLIC_MEDIA.videoValley,
        thumbnailFile: 'mountain-cabin.webp',
        width: 1280,
        height: 720,
        durationMs: 20020
      }
    ]
  },
  {
    id: 'res-tokens-json',
    kind: ResourceKind.ResourceKindJSON,
    sizeBytes: 387,
    ageSec: 4 * DAY + 2 * HOUR,
    copy: {
      'zh-CN': {
        title: '自然色谱设计令牌 (design-tokens.json)',
        note: '从湖泊、松林与极光中提取的强调色、表面层级与缓动曲线定义。'
      },
      en: {
        title: 'Natural Palette Design Tokens (design-tokens.json)',
        note: 'Accent colors, surface tiers, and easing curves sampled from lakes, pine forests, and auroras.'
      }
    },
    tags: ['design', 'visual'],
    sources: [
      {
        id: 'src-tokens-json',
        type: SourceType.SourceTypeFile,
        location: '/Users/demo/Design/tokens/design-tokens.json',
        sampleFile: 'design-tokens.json'
      }
    ]
  },
  {
    id: 'res-autumn-deer',
    kind: ResourceKind.ResourceKindImage,
    sizeBytes: 44032,
    ageSec: 5 * DAY + 8 * HOUR,
    copy: {
      'zh-CN': {
        title: '秋日林缘的野生梅花鹿',
        note: '柔和散射光下的 4:5 肖像构图，与深秋林地融为一体。'
      },
      en: {
        title: 'Wild Sika Deer at the Autumn Forest Edge',
        note: '4:5 portrait in soft diffused light blending naturally into late-autumn woods.'
      }
    },
    tags: ['wildlife', 'nature'],
    sources: [
      {
        id: 'src-autumn-deer',
        type: SourceType.SourceTypeFile,
        location: '/Users/demo/Pictures/Wildlife/autumn-deer.webp',
        sampleFile: 'autumn-deer.webp',
        thumbnailFile: 'autumn-deer.webp',
        width: 640,
        height: 800
      }
    ]
  },
  {
    id: 'res-ambient-music',
    kind: ResourceKind.ResourceKindAudio,
    sizeBytes: 4473313,
    ageSec: 6 * DAY + 11 * HOUR,
    copy: {
      'zh-CN': {
        title: '夜航器乐氛围曲 · SoundHelix No.1',
        note: '公开可直连播放的器乐氛围音轨，适合长时间深度工作时循环。'
      },
      en: {
        title: 'Night Flight Ambient Instrumental · SoundHelix No.1',
        note: 'Directly streamable instrumental ambient track suited for looping during long deep-work sessions.'
      }
    },
    tags: ['music', 'soundscape'],
    sources: [
      {
        id: 'src-ambient-music',
        type: SourceType.SourceTypeURL,
        location: PUBLIC_MEDIA.audioAmbientTrack,
        mediaUrl: PUBLIC_MEDIA.audioAmbientTrack,
        durationMs: 372715
      }
    ]
  },
  {
    id: 'res-waterfall-moss',
    kind: ResourceKind.ResourceKindImage,
    sizeBytes: 155648,
    ageSec: 7 * DAY + 5 * HOUR,
    copy: {
      'zh-CN': {
        title: '青苔幽谷间的飞瀑水流',
        note: '慢门拉丝拍出的山涧瀑布，竖长比例在画廊里很有呼吸感。'
      },
      en: {
        title: 'Cascading Waterfall in a Mossy Ravine',
        note: 'Long-exposure mountain stream waterfall whose tall vertical aspect adds breathing room in the gallery.'
      }
    },
    tags: ['botany'],
    sources: [
      {
        id: 'src-waterfall-moss',
        type: SourceType.SourceTypeFile,
        location: '/Users/demo/Pictures/FieldNotes/waterfall-moss.webp',
        sampleFile: 'waterfall-moss.webp',
        thumbnailFile: 'waterfall-moss.webp',
        width: 640,
        height: 880
      }
    ]
  },
  {
    id: 'res-snow-peak',
    kind: ResourceKind.ResourceKindImage,
    sizeBytes: 56320,
    ageSec: 8 * DAY + 16 * HOUR,
    copy: {
      'zh-CN': {
        title: '日照金山下的雪脊峰顶',
        note: '高海拔冷暖对比极强的一张 3:2 经典风光片。'
      },
      en: {
        title: 'Alpenglow Over a Snow-Covered Summit Ridge',
        note: 'Classic 3:2 high-altitude landscape with crisp warm-versus-cool tonal contrast.'
      }
    },
    tags: ['nature', 'visual'],
    sources: [
      {
        id: 'src-snow-peak',
        type: SourceType.SourceTypeFile,
        location: '/Users/demo/Pictures/Alpine/snow-peak.webp',
        sampleFile: 'snow-peak.webp',
        thumbnailFile: 'snow-peak.webp',
        width: 840,
        height: 560
      }
    ]
  },
  {
    id: 'res-flower-video',
    kind: ResourceKind.ResourceKindVideo,
    sizeBytes: 1128375,
    ageSec: 9 * DAY + 9 * HOUR,
    copy: {
      'zh-CN': {
        title: '盛放的金盏花微距延时',
        note: 'MDN CC0 公开自然延时短片，花瓣在暖阳下缓缓舒展。'
      },
      en: {
        title: 'Blooming Marigold Macro Time-Lapse',
        note: 'MDN CC0 nature time-lapse clip capturing petals slowly unfurling in warm sunlight.'
      }
    },
    tags: ['botany'],
    sources: [
      {
        id: 'src-flower-video',
        type: SourceType.SourceTypeURL,
        location: PUBLIC_MEDIA.videoFlower,
        mediaUrl: PUBLIC_MEDIA.videoFlower,
        thumbnailFile: 'fern-dewdrops.webp',
        width: 960,
        height: 540,
        durationMs: 5055
      }
    ]
  },
  {
    id: 'res-orbit-solver',
    kind: ResourceKind.ResourceKindJSON,
    sizeBytes: 1420,
    ageSec: 10 * DAY + 20 * HOUR,
    copy: {
      'zh-CN': {
        title: '星系轨道动力学求解器 (orbit-solver.ts)',
        note: '用于计算多恒星引力权重与行星椭圆轨道偏心率的核心 TypeScript 模块。'
      },
      en: {
        title: 'Galactic Orbital Dynamics Solver (orbit-solver.ts)',
        note: 'Core TypeScript module computing multi-star gravity weights and elliptical orbital eccentricities.'
      }
    },
    tags: ['engineering'],
    sources: [
      {
        id: 'src-orbit-solver',
        type: SourceType.SourceTypeFile,
        location: '/Users/demo/Projects/interweave/src/orbit-solver.ts',
        sampleFile: 'orbit-solver.ts'
      }
    ]
  },
  {
    id: 'res-release-checklist',
    kind: ResourceKind.ResourceKindDocument,
    sizeBytes: 560,
    ageSec: 10 * DAY + 22 * HOUR,
    copy: {
      'zh-CN': {
        title: '发布检查清单 (release-checklist.txt)',
        note: '纯文本格式示例，包含核心功能冒烟、跨平台核对与发布前收尾项。'
      },
      en: {
        title: 'Release Checklist (release-checklist.txt)',
        note: 'Plain text sample covering core smoke checks, cross-platform checks, and release wrap-up.'
      }
    },
    tags: ['engineering'],
    sources: [
      {
        id: 'src-release-checklist',
        type: SourceType.SourceTypeFile,
        location: '/Users/demo/Projects/interweave/docs/release-checklist.txt',
        sampleFile: 'release-checklist.txt'
      }
    ]
  },
  {
    id: 'res-http-server-go',
    kind: ResourceKind.ResourceKindJSON,
    sizeBytes: 860,
    ageSec: 10 * DAY + 23 * HOUR,
    copy: {
      'zh-CN': {
        title: '轻量健康检查服务 (http_server.go)',
        note: 'Go 标准库 HTTP 健康检查示例，用于展示 Go 语法高亮预览。'
      },
      en: {
        title: 'Lightweight Health Check Server (http_server.go)',
        note: 'Go stdlib HTTP health check sample showcasing Go syntax highlighting.'
      }
    },
    tags: ['engineering', 'mcp'],
    sources: [
      {
        id: 'src-http-server-go',
        type: SourceType.SourceTypeFile,
        location: '/Users/demo/Projects/interweave/cmd/http_server.go',
        sampleFile: 'http_server.go'
      }
    ]
  },
  {
    id: 'res-orbit-analyzer-py',
    kind: ResourceKind.ResourceKindJSON,
    sizeBytes: 740,
    ageSec: 11 * DAY,
    copy: {
      'zh-CN': {
        title: '轨道动能分析脚本 (orbit_analyzer.py)',
        note: 'Python dataclass 与类型标注示例，用于展示 Python 语法高亮预览。'
      },
      en: {
        title: 'Orbital Kinetic Analyzer (orbit_analyzer.py)',
        note: 'Python dataclass and type annotation sample showcasing Python syntax highlighting.'
      }
    },
    tags: ['engineering', 'ai'],
    sources: [
      {
        id: 'src-orbit-analyzer-py',
        type: SourceType.SourceTypeFile,
        location: '/Users/demo/Projects/interweave/scripts/orbit_analyzer.py',
        sampleFile: 'orbit_analyzer.py'
      }
    ]
  },
  {
    id: 'res-kingfisher',
    kind: ResourceKind.ResourceKindImage,
    sizeBytes: 19456,
    ageSec: 12 * DAY + 4 * HOUR,
    copy: {
      'zh-CN': {
        title: '枝头小憩的林鸟剪影',
        note: '简洁留白的枝头小鸟，浅景深让主体一眼聚焦。'
      },
      en: {
        title: 'Forest Bird Resting on a Twig',
        note: 'Clean negative space with shallow depth of field drawing immediate focus to the perched bird.'
      }
    },
    tags: ['wildlife'],
    sources: [
      {
        id: 'src-kingfisher',
        type: SourceType.SourceTypeFile,
        location: '/Users/demo/Pictures/Wildlife/kingfisher-bird.webp',
        sampleFile: 'kingfisher-bird.webp',
        thumbnailFile: 'kingfisher-bird.webp',
        width: 760,
        height: 600
      }
    ]
  },
  {
    id: 'res-golden-dunes',
    kind: ResourceKind.ResourceKindImage,
    sizeBytes: 25600,
    ageSec: 13 * DAY + 17 * HOUR,
    copy: {
      'zh-CN': {
        title: '暮色沙丘的蜿蜒光影线',
        note: '4:3 黄金时刻沙漠脊线，明暗交界如雕塑般利落。'
      },
      en: {
        title: 'Winding Light & Shadow Along Dusk Dunes',
        note: '4:3 golden-hour desert ridgelines with sculptural light-and-shadow separation.'
      }
    },
    tags: ['nature', 'visual'],
    sources: [
      {
        id: 'src-golden-dunes',
        type: SourceType.SourceTypeFile,
        location: '/Users/demo/Pictures/Desert/golden-dunes.webp',
        sampleFile: 'golden-dunes.webp',
        thumbnailFile: 'golden-dunes.webp',
        width: 800,
        height: 600
      }
    ]
  },
  {
    id: 'res-rain-audio',
    kind: ResourceKind.ResourceKindAudio,
    sizeBytes: 1819421,
    ageSec: 15 * DAY + 3 * HOUR,
    copy: {
      'zh-CN': {
        title: '午后窗边细雨白噪音',
        note: '细密柔和的自然雨声环境音，阅读长文时很舒服。'
      },
      en: {
        title: 'Afternoon Window Drizzle Ambient Rain',
        note: 'Fine, gentle rain ambience for comfortable long-form reading.'
      }
    },
    tags: ['soundscape'],
    sources: [
      {
        id: 'src-rain-audio',
        type: SourceType.SourceTypeURL,
        location: PUBLIC_MEDIA.audioRainWindow,
        mediaUrl: PUBLIC_MEDIA.audioRainWindow,
        durationMs: 151557
      }
    ]
  },
  {
    id: 'res-mcp-config',
    kind: ResourceKind.ResourceKindJSON,
    sizeBytes: 312,
    ageSec: 16 * DAY + 10 * HOUR,
    copy: {
      'zh-CN': {
        title: '客户端 MCP 配置文件 (mcp-config.json)',
        note: '本地回环地址 127.0.0.1:38415 的标准 Streamable HTTP 配置示例。'
      },
      en: {
        title: 'Client MCP Configuration (mcp-config.json)',
        note: 'Standard Streamable HTTP configuration example bound to localhost 127.0.0.1:38415.'
      }
    },
    tags: ['mcp', 'ai'],
    sources: [
      {
        id: 'src-mcp-config',
        type: SourceType.SourceTypeFile,
        location: '/Users/demo/.config/interweave/mcp-config.json',
        sampleFile: 'mcp-config.json'
      }
    ]
  },
  {
    id: 'res-deep-ocean',
    kind: ResourceKind.ResourceKindImage,
    sizeBytes: 23552,
    ageSec: 18 * DAY + 7 * HOUR,
    copy: {
      'zh-CN': {
        title: '深海浪纹与幽蓝海面',
        note: '极简海面质感与微妙波光，常拿来参考暗蓝系渐变。'
      },
      en: {
        title: 'Deep Ocean Ripples & Midnight Blue Surface',
        note: 'Minimalist water texture and subtle shimmer frequently referenced for deep-blue gradients.'
      }
    },
    tags: ['coast'],
    sources: [
      {
        id: 'src-deep-ocean',
        type: SourceType.SourceTypeFile,
        location: '/Users/demo/Pictures/Coast/humpback-whale.webp',
        sampleFile: 'humpback-whale.webp',
        thumbnailFile: 'humpback-whale.webp',
        width: 920,
        height: 560
      }
    ]
  },
  {
    id: 'res-wild-video',
    kind: ResourceKind.ResourceKindVideo,
    sizeBytes: 6159899,
    ageSec: 20 * DAY + 12 * HOUR,
    copy: {
      'zh-CN': {
        title: '原野生态与自然光影纪实',
        note: '高清公开自然生态影像片段，搭配轻快剪辑节奏。'
      },
      en: {
        title: 'Wilderness Ecology & Natural Light Documentary',
        note: 'HD public nature ecology reel with a brisk editorial pace.'
      }
    },
    tags: ['footage'],
    sources: [
      {
        id: 'src-wild-video',
        type: SourceType.SourceTypeURL,
        location: PUBLIC_MEDIA.videoWild,
        mediaUrl: PUBLIC_MEDIA.videoWild,
        thumbnailFile: 'autumn-deer.webp',
        width: 1280,
        height: 720,
        durationMs: 20020
      }
    ]
  },
  {
    id: 'res-arch-notes',
    kind: ResourceKind.ResourceKindDocument,
    sizeBytes: 2140,
    ageSec: 22 * DAY + 5 * HOUR,
    copy: {
      'zh-CN': {
        title: '本地优先架构与文件监听笔记',
        note: '记录 inode 追踪、跨平台文件移动静默跟随与零侵入索引设计。'
      },
      en: {
        title: 'Local-First Architecture & File Watcher Notes',
        note: 'Covers inode tracking, silent cross-platform move following, and zero-intrusion indexing.'
      }
    },
    tags: ['engineering'],
    sources: [
      {
        id: 'src-arch-notes',
        type: SourceType.SourceTypeFile,
        location: '/Users/demo/Notes/architecture-notes.md',
        sampleFile: 'architecture-notes.md',
        isPreferred: true
      },
      {
        id: 'src-arch-web',
        type: SourceType.SourceTypeURL,
        location: 'https://www.inkandswitch.com/local-first/',
        isPreferred: false
      }
    ]
  },
  {
    id: 'res-fern-dewdrops',
    kind: ResourceKind.ResourceKindImage,
    sizeBytes: 156672,
    ageSec: 24 * DAY + 15 * HOUR,
    copy: {
      'zh-CN': {
        title: '林冠晨光穿透翠绿林叶',
        note: '正方构图的森林穹顶光束，自然绿意非常舒缓。'
      },
      en: {
        title: 'Morning Sunbeams Through Emerald Canopy Leaves',
        note: 'Square-framed forest canopy shafts of light with calming natural greens.'
      }
    },
    tags: ['botany'],
    sources: [
      {
        id: 'src-fern-dewdrops',
        type: SourceType.SourceTypeFile,
        location: '/Users/demo/Pictures/Botany/fern-dewdrops.webp',
        sampleFile: 'fern-dewdrops.webp',
        thumbnailFile: 'fern-dewdrops.webp',
        width: 720,
        height: 720
      }
    ]
  },
  {
    id: 'res-mountain-sunrise',
    kind: ResourceKind.ResourceKindImage,
    sizeBytes: 68608,
    ageSec: 26 * DAY + 9 * HOUR,
    copy: {
      'zh-CN': {
        title: '云海翻涌的破晓山脊',
        note: '薄雾从谷底缓缓升起，暖金晨曦刚好掠过山脊线。'
      },
      en: {
        title: 'Daybreak Mountain Ridge Above Rolling Clouds',
        note: 'Mist rises gently from the valley floor as warm gold dawn grazes the ridge.'
      }
    },
    tags: ['nature'],
    sources: [
      {
        id: 'src-mountain-sunrise',
        type: SourceType.SourceTypeFile,
        location: '/Users/demo/Pictures/Alpine/mountain-cabin.webp',
        sampleFile: 'mountain-cabin.webp',
        thumbnailFile: 'mountain-cabin.webp',
        width: 860,
        height: 580
      }
    ]
  },
  {
    id: 'res-ocean-cliffs',
    kind: ResourceKind.ResourceKindImage,
    sizeBytes: 39936,
    ageSec: 28 * DAY + 4 * HOUR,
    copy: {
      'zh-CN': {
        title: '晴日白浪与浅蓝海岸线',
        note: '清爽通透的海岸蓝白配色，用于浅色界面留白参考。'
      },
      en: {
        title: 'Sunlit White Surf & Pale Blue Coastline',
        note: 'Airy coastal blue-and-white palette used as a whitespace reference for light UI themes.'
      }
    },
    tags: ['coast'],
    sources: [
      {
        id: 'src-ocean-cliffs',
        type: SourceType.SourceTypeFile,
        location: '/Users/demo/Pictures/Coast/ocean-cliffs.webp',
        sampleFile: 'ocean-cliffs.webp',
        thumbnailFile: 'ocean-cliffs.webp',
        width: 880,
        height: 580
      }
    ]
  },
  {
    id: 'res-editorial-manifesto',
    kind: ResourceKind.ResourceKindDocument,
    sizeBytes: 1380,
    ageSec: 30 * DAY + 11 * HOUR,
    copy: {
      'zh-CN': {
        title: '数字花园与扁平知识网络手记',
        note: '为什么用语义标签替代深层文件夹，让跨领域灵感自然相连。'
      },
      en: {
        title: 'Digital Gardens & Flat Knowledge Networks',
        note: 'Why semantic tags beat deep folder trees for connecting cross-disciplinary ideas.'
      }
    },
    tags: ['reading'],
    sources: [
      {
        id: 'src-editorial-manifesto',
        type: SourceType.SourceTypeFile,
        location: '/Users/demo/Notes/reading/editorial-manifesto.md',
        sampleFile: 'editorial-manifesto.md'
      }
    ]
  },
  // 外环彗星（未贴标签的随手收藏，保留有机生长空间）
  {
    id: 'res-comet-mcp-spec',
    kind: ResourceKind.ResourceKindWeb,
    sizeBytes: null,
    ageSec: 3 * DAY + 2 * HOUR,
    copy: {
      'zh-CN': {
        title: 'Model Context Protocol 官方规范文档',
        note: '待整理：Streamable HTTP 传输层与工具发现协议参考。'
      },
      en: {
        title: 'Model Context Protocol Specification',
        note: 'To organize: reference for the Streamable HTTP transport and tool discovery protocol.'
      }
    },
    tags: [],
    sources: [
      {
        id: 'src-comet-mcp-spec',
        type: SourceType.SourceTypeURL,
        location: 'https://modelcontextprotocol.io/specification'
      }
    ]
  },
  {
    id: 'res-comet-natgeo',
    kind: ResourceKind.ResourceKindWeb,
    sizeBytes: null,
    ageSec: 11 * DAY + 13 * HOUR,
    copy: {
      'zh-CN': {
        title: '国家地理 · 年度自然摄影精选',
        note: '周末慢慢翻看的自然与野生动物摄影合集。'
      },
      en: {
        title: 'National Geographic · Annual Nature Photography Picks',
        note: 'Nature and wildlife photography collection saved for relaxed weekend browsing.'
      }
    },
    tags: [],
    sources: [
      {
        id: 'src-comet-natgeo',
        type: SourceType.SourceTypeURL,
        location: 'https://www.nationalgeographic.com/photography'
      }
    ]
  },
  {
    id: 'res-comet-wails',
    kind: ResourceKind.ResourceKindWeb,
    sizeBytes: null,
    ageSec: 19 * DAY + 8 * HOUR,
    copy: {
      'zh-CN': {
        title: 'Wails v3 桌面应用架构文档',
        note: '原生窗口、系统托盘与 Go 后端绑定参考。'
      },
      en: {
        title: 'Wails v3 Desktop Architecture Docs',
        note: 'Reference for native windows, system tray integration, and Go backend bindings.'
      }
    },
    tags: [],
    sources: [
      {
        id: 'src-comet-wails',
        type: SourceType.SourceTypeURL,
        location: 'https://v3alpha.wails.io/'
      }
    ]
  },
  {
    id: 'res-comet-apple-hig',
    kind: ResourceKind.ResourceKindWeb,
    sizeBytes: null,
    ageSec: 33 * DAY + 6 * HOUR,
    copy: {
      'zh-CN': {
        title: 'Apple Human Interface Guidelines',
        note: '窗口层级、材质与动效克制度的常备参考。'
      },
      en: {
        title: 'Apple Human Interface Guidelines',
        note: 'Go-to reference for window hierarchy, materials, and motion restraint.'
      }
    },
    tags: [],
    sources: [
      {
        id: 'src-comet-apple-hig',
        type: SourceType.SourceTypeURL,
        location: 'https://developer.apple.com/design/human-interface-guidelines/'
      }
    ]
  }
]

const TAG_SEED_BY_ID = new Map<string, TagSeed>(Object.values(TAG_SEEDS).map(seed => [seed.id, seed]))
const RESOURCE_SEED_BY_ID = new Map<string, ResourceSeed>(RESOURCE_SEEDS.map(seed => [seed.id, seed]))

export function getLocalizedDemoTagName(tagId: string, locale: ResolvedLocale): string | undefined {
  return TAG_SEED_BY_ID.get(tagId)?.names[locale]
}

export function getLocalizedDemoResourceCopy(
  resourceId: string,
  locale: ResolvedLocale
): { title: string; note: string } | undefined {
  const copy = RESOURCE_SEED_BY_ID.get(resourceId)?.copy[locale]
  return copy ? { title: copy.title, note: copy.note } : undefined
}

function resolveLocalizedSampleFile(sampleFile: SourceSeed['sampleFile'], locale: ResolvedLocale): string | undefined {
  if (!sampleFile) return undefined
  return typeof sampleFile === 'string' ? sampleFile : sampleFile[locale]
}

function resolveSampleAssetUrl(file: string): string {
  return /\.webp$/i.test(file)
    ? (buildR2AssetUrl(`${SAMPLE_KEY_PREFIX}${file}`, DEFAULT_CDN_ORIGIN) ?? resolveSampleUrl(`samples/${file}`))
    : resolveSampleUrl(`samples/${file}`)
}

export function getLocalizedDemoSourceMediaUrl(
  resourceId: string,
  sourceId: string,
  locale: ResolvedLocale
): string | undefined {
  const sourceSeed = RESOURCE_SEED_BY_ID.get(resourceId)?.sources.find(seed => seed.id === sourceId)
  if (!sourceSeed) return undefined
  if (sourceSeed.mediaUrl) return sourceSeed.mediaUrl
  const file = resolveLocalizedSampleFile(sourceSeed.sampleFile, locale)
  return file ? resolveSampleAssetUrl(file) : undefined
}

function resolveSampleThumbnailUrl(url: string | undefined): string | undefined {
  if (!url || !url.startsWith(`${DEFAULT_CDN_ORIGIN}/`)) return url
  return (
    buildCloudflareImageUrl(url, {
      origin: DEFAULT_CDN_ORIGIN,
      width: 800,
      quality: 95,
      format: 'webp'
    }) ?? url
  )
}

function projectTag(key: TagKey, locale: ResolvedLocale): TagDTO {
  const seed = TAG_SEEDS[key]
  return {
    id: seed.id,
    name: seed.names[locale],
    created_at: DEFAULT_NOW_SEC - seed.ageSec,
    color: seed.color,
    protected: false
  }
}

function projectSource(
  resourceId: string,
  timestamp: number,
  seed: SourceSeed,
  index: number,
  locale: ResolvedLocale
): SourceDTO {
  const sampleFile = resolveLocalizedSampleFile(seed.sampleFile, locale)
  const mediaUrl = seed.mediaUrl ?? (sampleFile ? resolveSampleAssetUrl(sampleFile) : undefined)
  const rawThumbnail = seed.thumbnailFile ? resolveSampleAssetUrl(seed.thumbnailFile) : undefined
  const thumbnailUrl = resolveSampleThumbnailUrl(rawThumbnail)
  return {
    id: seed.id,
    resource_id: resourceId,
    type: seed.type,
    location: seed.location,
    available: true,
    ...(mediaUrl !== undefined ? { media_url: mediaUrl } : {}),
    ...(thumbnailUrl !== undefined ? { thumbnail_url: thumbnailUrl } : {}),
    is_preferred: seed.isPreferred ?? index === 0,
    order_index: index,
    ...(seed.width !== undefined ? { width: seed.width } : {}),
    ...(seed.height !== undefined ? { height: seed.height } : {}),
    ...(seed.durationMs !== undefined ? { duration_ms: seed.durationMs } : {}),
    created_at: timestamp,
    updated_at: timestamp
  }
}

export function createInitialDemoResources(locale: ResolvedLocale = 'zh-CN'): ResourceDTO[] {
  return RESOURCE_SEEDS.map(seed => {
    const timestamp = DEFAULT_NOW_SEC - seed.ageSec
    const copy = seed.copy[locale]
    return {
      id: seed.id,
      title: copy.title,
      kind: seed.kind,
      size_bytes: seed.sizeBytes,
      manual: true,
      ingestion_origin: IngestionOrigin.IngestionOriginManual,
      note: copy.note,
      created_at: timestamp,
      updated_at: timestamp,
      sources: seed.sources.map((sourceSeed, index) => projectSource(seed.id, timestamp, sourceSeed, index, locale)),
      tags: seed.tags.map(tagKey => projectTag(tagKey, locale))
    }
  })
}
