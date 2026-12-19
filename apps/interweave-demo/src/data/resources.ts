import { ResourceKind, SourceType, TagColor } from '../stubs/bindings'
import type {
  ResourceDTO,
  TagDTO
} from '../stubs/bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service'

export function resolveSampleUrl(relativePath: string): string {
  const base =
    typeof window !== 'undefined'
      ? new URL(import.meta.env.BASE_URL ?? './', window.location.href)
      : new URL('https://demo.local/')
  return new URL(relativePath, base).href
}

const NOW = Math.floor(Date.now() / 1000)
const MIN = 60
const HOUR = 3600
const DAY = 86400

// Publicly accessible, verified (HTTP 200) nature/wildlife video & ambient audio URLs
const PUBLIC_MEDIA = {
  videoFlower: 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4',
  videoCoast: 'https://videos.pexels.com/video-files/1409899/1409899-hd_1920_1080_25fps.mp4',
  videoValley: 'https://videos.pexels.com/video-files/3571264/3571264-uhd_2560_1440_30fps.mp4',
  videoWild: 'https://videos.pexels.com/video-files/2169880/2169880-hd_1920_1080_30fps.mp4',
  audioForestBirds: 'https://assets.mixkit.co/active_storage/sfx/2432/2432-preview.mp3',
  audioRainWindow: 'https://assets.mixkit.co/active_storage/sfx/1210/1210-preview.mp3',
  audioAmbientTrack: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3'
} as const

/**
 * 错落有致的星系拓扑：大中小星团自然混排，覆盖自然风光、野生动物、声景音乐、设计视觉与工程笔记，
 * 外加 4 颗无标签外环彗星。保留 tag-design 与 tag-visual 桥接关系以兼容星图测试。
 */
const TAGS: Record<string, TagDTO> = {
  // 大星团 A：自然摄影 · 野生动物 · 光影构图（视觉灵感 & 设计系统桥接）
  nature: { id: 'tag-nature', name: '山川自然', created_at: NOW - 46 * DAY, color: TagColor.TagColorEmerald },
  wildlife: { id: 'tag-wildlife', name: '野生动物', created_at: NOW - 41 * DAY, color: TagColor.TagColorAmber },
  visual: { id: 'tag-visual', name: '视觉灵感', created_at: NOW - 38 * DAY, color: TagColor.TagColorPurple },
  design: { id: 'tag-design', name: '设计系统', created_at: NOW - 35 * DAY, color: TagColor.TagColorBlue },

  // 中星团 B：海岸与极光 · 延时影像
  coast: { id: 'tag-coast', name: '海岸极光', created_at: NOW - 31 * DAY, color: TagColor.TagColorCyan },
  footage: { id: 'tag-footage', name: '自然影像', created_at: NOW - 29 * DAY, color: TagColor.TagColorTeal },

  // 中星团 C：田野声景 · 专注音乐
  soundscape: { id: 'tag-soundscape', name: '自然声景', created_at: NOW - 26 * DAY, color: TagColor.TagColorOrange },
  music: { id: 'tag-music', name: '专注器乐', created_at: NOW - 23 * DAY, color: TagColor.TagColorPink },

  // 中星团 D：工程手记 · AI 工作流 · MCP 生态
  engineering: { id: 'tag-eng', name: '工程手记', created_at: NOW - 19 * DAY, color: TagColor.TagColorIndigo },
  ai: { id: 'tag-ai', name: 'AI 工作流', created_at: NOW - 16 * DAY, color: TagColor.TagColorViolet },
  mcp: { id: 'tag-mcp', name: 'MCP 生态', created_at: NOW - 14 * DAY, color: TagColor.TagColorSky },

  // 小星团 E：植物微距
  botany: { id: 'tag-botany', name: '森林植物', created_at: NOW - 11 * DAY, color: TagColor.TagColorEmerald },

  // 小星团 F：深度阅读
  reading: { id: 'tag-reading', name: '深度阅读', created_at: NOW - 8 * DAY, color: TagColor.TagColorRed }
}

export function createInitialDemoResources(): ResourceDTO[] {
  const sampleUrl = (file: string) => resolveSampleUrl(`samples/${file}`)

  // 有意按真实收集时间交错排列（不按标签机械分段），让列表、画廊和星图都呈现自然错落感
  return [
    {
      id: 'res-alpine-lake',
      title: '优胜美地山谷晨雾与镜湖',
      kind: ResourceKind.ResourceKindImage,
      size_bytes: 67584,
      manual: true,
      note: '清晨低角度逆光穿透松林薄雾，湖面倒影层次极其克制，适合做宽幅视觉基准。',
      created_at: NOW - 18 * MIN,
      updated_at: NOW - 18 * MIN,
      sources: [
        {
          id: 'src-alpine-lake',
          resource_id: 'res-alpine-lake',
          type: SourceType.SourceTypeFile,
          location: '/Users/demo/Pictures/FieldNotes/alpine-lake.webp',
          available: true,
          media_url: sampleUrl('alpine-lake.webp'),
          thumbnail_url: sampleUrl('alpine-lake.webp'),
          is_preferred: true,
          order_index: 0,
          width: 960,
          height: 600,
          created_at: NOW - 18 * MIN,
          updated_at: NOW - 18 * MIN
        }
      ],
      tags: [TAGS.nature, TAGS.visual, TAGS.design]
    },
    {
      id: 'res-red-fox',
      title: '雪地回眸的赤狐',
      kind: ResourceKind.ResourceKindImage,
      size_bytes: 24576,
      manual: true,
      note: '纯白雪原里一抹暖橘皮毛，方构图在画廊里视觉重心非常稳。',
      created_at: NOW - 2 * HOUR - 15 * MIN,
      updated_at: NOW - 2 * HOUR - 15 * MIN,
      sources: [
        {
          id: 'src-red-fox',
          resource_id: 'res-red-fox',
          type: SourceType.SourceTypeFile,
          location: '/Users/demo/Pictures/Wildlife/red-fox.webp',
          available: true,
          media_url: sampleUrl('red-fox.webp'),
          thumbnail_url: sampleUrl('red-fox.webp'),
          is_preferred: true,
          order_index: 0,
          width: 720,
          height: 720,
          created_at: NOW - 2 * HOUR - 15 * MIN,
          updated_at: NOW - 2 * HOUR - 15 * MIN
        }
      ],
      tags: [TAGS.wildlife, TAGS.visual]
    },
    {
      id: 'res-coast-video',
      title: '海岸浪涌与金色礁石航拍',
      kind: ResourceKind.ResourceKindVideo,
      size_bytes: 4820910,
      manual: true,
      note: '1080p 公开航拍片段，浪花拍岸的节奏感非常适合作为自然影像参考。',
      created_at: NOW - 5 * HOUR - 40 * MIN,
      updated_at: NOW - 5 * HOUR - 40 * MIN,
      sources: [
        {
          id: 'src-coast-video',
          resource_id: 'res-coast-video',
          type: SourceType.SourceTypeURL,
          location: PUBLIC_MEDIA.videoCoast,
          available: true,
          media_url: PUBLIC_MEDIA.videoCoast,
          thumbnail_url: sampleUrl('ocean-cliffs.webp'),
          is_preferred: true,
          order_index: 0,
          width: 1920,
          height: 1080,
          duration_ms: 15000,
          created_at: NOW - 5 * HOUR - 40 * MIN,
          updated_at: NOW - 5 * HOUR - 40 * MIN
        }
      ],
      tags: [TAGS.coast, TAGS.footage, TAGS.nature]
    },
    {
      id: 'res-misty-forest',
      title: '雾霭中的针叶古林',
      kind: ResourceKind.ResourceKindImage,
      size_bytes: 101376,
      manual: true,
      note: '竖版长焦压缩空间，前后三层松影自然拉开景深。',
      created_at: NOW - 11 * HOUR,
      updated_at: NOW - 11 * HOUR,
      sources: [
        {
          id: 'src-misty-forest',
          resource_id: 'res-misty-forest',
          type: SourceType.SourceTypeFile,
          location: '/Users/demo/Pictures/FieldNotes/misty-forest.webp',
          available: true,
          media_url: sampleUrl('misty-forest.webp'),
          thumbnail_url: sampleUrl('misty-forest.webp'),
          is_preferred: true,
          order_index: 0,
          width: 640,
          height: 860,
          created_at: NOW - 11 * HOUR,
          updated_at: NOW - 11 * HOUR
        }
      ],
      tags: [TAGS.nature, TAGS.botany]
    },
    {
      id: 'res-forest-birds-audio',
      title: '晨林鸟鸣与微风田野录音',
      kind: ResourceKind.ResourceKindAudio,
      size_bytes: 386420,
      manual: true,
      note: '干净清透的清晨林间鸟鸣采样，写作或整理图谱时播放很放松。',
      created_at: NOW - 1 * DAY - 3 * HOUR,
      updated_at: NOW - 1 * DAY - 3 * HOUR,
      sources: [
        {
          id: 'src-forest-birds-audio',
          resource_id: 'res-forest-birds-audio',
          type: SourceType.SourceTypeURL,
          location: PUBLIC_MEDIA.audioForestBirds,
          available: true,
          media_url: PUBLIC_MEDIA.audioForestBirds,
          is_preferred: true,
          order_index: 0,
          duration_ms: 18000,
          created_at: NOW - 1 * DAY - 3 * HOUR,
          updated_at: NOW - 1 * DAY - 3 * HOUR
        }
      ],
      tags: [TAGS.soundscape, TAGS.nature]
    },
    {
      id: 'res-mcp-guide',
      title: '本地 MCP 服务接入与工具清单',
      kind: ResourceKind.ResourceKindDocument,
      size_bytes: 1640,
      manual: true,
      note: '记录 Streamable HTTP 端点、只读与整理工具边界，供 ChatGPT / Claude / Cursor 接入。',
      created_at: NOW - 1 * DAY - 14 * HOUR,
      updated_at: NOW - 1 * DAY - 14 * HOUR,
      sources: [
        {
          id: 'src-mcp-guide',
          resource_id: 'res-mcp-guide',
          type: SourceType.SourceTypeFile,
          location: '/Users/demo/Notes/ai/mcp-integration.md',
          available: true,
          media_url: sampleUrl('mcp-integration.md'),
          is_preferred: true,
          order_index: 0,
          created_at: NOW - 1 * DAY - 14 * HOUR,
          updated_at: NOW - 1 * DAY - 14 * HOUR
        }
      ],
      tags: [TAGS.mcp, TAGS.ai, TAGS.engineering]
    },
    {
      id: 'res-northern-lights',
      title: '冰岛峡湾夜空的极光幕帘',
      kind: ResourceKind.ResourceKindImage,
      size_bytes: 40960,
      manual: true,
      note: '16:9 宽幅极光实拍，翡翠绿与深靛夜空的过渡启发了星图暗色模式色板。',
      created_at: NOW - 2 * DAY - 4 * HOUR,
      updated_at: NOW - 2 * DAY - 4 * HOUR,
      sources: [
        {
          id: 'src-northern-lights',
          resource_id: 'res-northern-lights',
          type: SourceType.SourceTypeFile,
          location: '/Users/demo/Pictures/Iceland/northern-lights.webp',
          available: true,
          media_url: sampleUrl('northern-lights.webp'),
          thumbnail_url: sampleUrl('northern-lights.webp'),
          is_preferred: true,
          order_index: 0,
          width: 960,
          height: 540,
          created_at: NOW - 2 * DAY - 4 * HOUR,
          updated_at: NOW - 2 * DAY - 4 * HOUR
        }
      ],
      tags: [TAGS.coast, TAGS.visual, TAGS.design]
    },
    {
      id: 'res-owl-portrait',
      title: '静栖枯枝的林间猫头鹰',
      kind: ResourceKind.ResourceKindImage,
      size_bytes: 123904,
      manual: true,
      note: '5:7 竖幅野生动物特写，羽毛纹理细节非常耐看。',
      created_at: NOW - 2 * DAY - 19 * HOUR,
      updated_at: NOW - 2 * DAY - 19 * HOUR,
      sources: [
        {
          id: 'src-owl-portrait',
          resource_id: 'res-owl-portrait',
          type: SourceType.SourceTypeFile,
          location: '/Users/demo/Pictures/Wildlife/owl-portrait.webp',
          available: true,
          media_url: sampleUrl('owl-portrait.webp'),
          thumbnail_url: sampleUrl('owl-portrait.webp'),
          is_preferred: true,
          order_index: 0,
          width: 600,
          height: 840,
          created_at: NOW - 2 * DAY - 19 * HOUR,
          updated_at: NOW - 2 * DAY - 19 * HOUR
        }
      ],
      tags: [TAGS.wildlife]
    },
    {
      id: 'res-valley-video',
      title: '晨光漫过雾林山谷航拍',
      kind: ResourceKind.ResourceKindVideo,
      size_bytes: 6412000,
      manual: true,
      note: '缓慢滑翔于云雾松谷之上的高帧率航拍短片。',
      created_at: NOW - 3 * DAY - 6 * HOUR,
      updated_at: NOW - 3 * DAY - 6 * HOUR,
      sources: [
        {
          id: 'src-valley-video',
          resource_id: 'res-valley-video',
          type: SourceType.SourceTypeURL,
          location: PUBLIC_MEDIA.videoValley,
          available: true,
          media_url: PUBLIC_MEDIA.videoValley,
          thumbnail_url: sampleUrl('mountain-cabin.webp'),
          is_preferred: true,
          order_index: 0,
          width: 2560,
          height: 1440,
          duration_ms: 14000,
          created_at: NOW - 3 * DAY - 6 * HOUR,
          updated_at: NOW - 3 * DAY - 6 * HOUR
        }
      ],
      tags: [TAGS.footage, TAGS.nature]
    },
    {
      id: 'res-tokens-json',
      title: '自然色谱设计令牌 (design-tokens.json)',
      kind: ResourceKind.ResourceKindJSON,
      size_bytes: 387,
      manual: true,
      note: '从湖泊、松林与极光中提取的强调色、表面层级与缓动曲线定义。',
      created_at: NOW - 4 * DAY - 2 * HOUR,
      updated_at: NOW - 4 * DAY - 2 * HOUR,
      sources: [
        {
          id: 'src-tokens-json',
          resource_id: 'res-tokens-json',
          type: SourceType.SourceTypeFile,
          location: '/Users/demo/Design/tokens/design-tokens.json',
          available: true,
          media_url: sampleUrl('design-tokens.json'),
          is_preferred: true,
          order_index: 0,
          created_at: NOW - 4 * DAY - 2 * HOUR,
          updated_at: NOW - 4 * DAY - 2 * HOUR
        }
      ],
      tags: [TAGS.design, TAGS.engineering]
    },
    {
      id: 'res-autumn-deer',
      title: '秋日林缘的野生梅花鹿',
      kind: ResourceKind.ResourceKindImage,
      size_bytes: 44032,
      manual: true,
      note: '柔和散射光下的 4:5 肖像构图，与深秋林地融为一体。',
      created_at: NOW - 5 * DAY - 8 * HOUR,
      updated_at: NOW - 5 * DAY - 8 * HOUR,
      sources: [
        {
          id: 'src-autumn-deer',
          resource_id: 'res-autumn-deer',
          type: SourceType.SourceTypeFile,
          location: '/Users/demo/Pictures/Wildlife/autumn-deer.webp',
          available: true,
          media_url: sampleUrl('autumn-deer.webp'),
          thumbnail_url: sampleUrl('autumn-deer.webp'),
          is_preferred: true,
          order_index: 0,
          width: 640,
          height: 800,
          created_at: NOW - 5 * DAY - 8 * HOUR,
          updated_at: NOW - 5 * DAY - 8 * HOUR
        }
      ],
      tags: [TAGS.wildlife, TAGS.nature]
    },
    {
      id: 'res-ambient-music',
      title: '夜航器乐氛围曲 · SoundHelix No.1',
      kind: ResourceKind.ResourceKindAudio,
      size_bytes: 5912400,
      manual: true,
      note: '公开可直连播放的器乐氛围音轨，适合长时间深度工作时循环。',
      created_at: NOW - 6 * DAY - 11 * HOUR,
      updated_at: NOW - 6 * DAY - 11 * HOUR,
      sources: [
        {
          id: 'src-ambient-music',
          resource_id: 'res-ambient-music',
          type: SourceType.SourceTypeURL,
          location: PUBLIC_MEDIA.audioAmbientTrack,
          available: true,
          media_url: PUBLIC_MEDIA.audioAmbientTrack,
          is_preferred: true,
          order_index: 0,
          duration_ms: 372000,
          created_at: NOW - 6 * DAY - 11 * HOUR,
          updated_at: NOW - 6 * DAY - 11 * HOUR
        }
      ],
      tags: [TAGS.music, TAGS.soundscape]
    },
    {
      id: 'res-waterfall-moss',
      title: '青苔幽谷间的飞瀑水流',
      kind: ResourceKind.ResourceKindImage,
      size_bytes: 155648,
      manual: true,
      note: '慢门拉丝拍出的山涧瀑布，竖长比例在画廊里很有呼吸感。',
      created_at: NOW - 7 * DAY - 5 * HOUR,
      updated_at: NOW - 7 * DAY - 5 * HOUR,
      sources: [
        {
          id: 'src-waterfall-moss',
          resource_id: 'res-waterfall-moss',
          type: SourceType.SourceTypeFile,
          location: '/Users/demo/Pictures/FieldNotes/waterfall-moss.webp',
          available: true,
          media_url: sampleUrl('waterfall-moss.webp'),
          thumbnail_url: sampleUrl('waterfall-moss.webp'),
          is_preferred: true,
          order_index: 0,
          width: 640,
          height: 880,
          created_at: NOW - 7 * DAY - 5 * HOUR,
          updated_at: NOW - 7 * DAY - 5 * HOUR
        }
      ],
      tags: [TAGS.nature, TAGS.botany, TAGS.visual]
    },
    {
      id: 'res-snow-peak',
      title: '日照金山下的雪脊峰顶',
      kind: ResourceKind.ResourceKindImage,
      size_bytes: 56320,
      manual: true,
      note: '高海拔冷暖对比极强的一张 3:2 经典风光片。',
      created_at: NOW - 8 * DAY - 16 * HOUR,
      updated_at: NOW - 8 * DAY - 16 * HOUR,
      sources: [
        {
          id: 'src-snow-peak',
          resource_id: 'res-snow-peak',
          type: SourceType.SourceTypeFile,
          location: '/Users/demo/Pictures/Alpine/snow-peak.webp',
          available: true,
          media_url: sampleUrl('snow-peak.webp'),
          thumbnail_url: sampleUrl('snow-peak.webp'),
          is_preferred: true,
          order_index: 0,
          width: 840,
          height: 560,
          created_at: NOW - 8 * DAY - 16 * HOUR,
          updated_at: NOW - 8 * DAY - 16 * HOUR
        }
      ],
      tags: [TAGS.nature, TAGS.visual]
    },
    {
      id: 'res-flower-video',
      title: '盛放的金盏花微距延时',
      kind: ResourceKind.ResourceKindVideo,
      size_bytes: 943718,
      manual: true,
      note: 'MDN CC0 公开自然延时短片，花瓣在暖阳下缓缓舒展。',
      created_at: NOW - 9 * DAY - 9 * HOUR,
      updated_at: NOW - 9 * DAY - 9 * HOUR,
      sources: [
        {
          id: 'src-flower-video',
          resource_id: 'res-flower-video',
          type: SourceType.SourceTypeURL,
          location: PUBLIC_MEDIA.videoFlower,
          available: true,
          media_url: PUBLIC_MEDIA.videoFlower,
          thumbnail_url: sampleUrl('fern-dewdrops.webp'),
          is_preferred: true,
          order_index: 0,
          width: 640,
          height: 360,
          duration_ms: 5000,
          created_at: NOW - 9 * DAY - 9 * HOUR,
          updated_at: NOW - 9 * DAY - 9 * HOUR
        }
      ],
      tags: [TAGS.botany, TAGS.footage]
    },
    {
      id: 'res-orbit-solver',
      title: '星系轨道动力学求解器 (orbit-solver.ts)',
      kind: ResourceKind.ResourceKindFile,
      size_bytes: 1420,
      manual: true,
      note: '用于计算多恒星引力权重与行星椭圆轨道偏心率的核心 TypeScript 模块。',
      created_at: NOW - 10 * DAY - 20 * HOUR,
      updated_at: NOW - 10 * DAY - 20 * HOUR,
      sources: [
        {
          id: 'src-orbit-solver',
          resource_id: 'res-orbit-solver',
          type: SourceType.SourceTypeFile,
          location: '/Users/demo/Projects/interweave/src/orbit-solver.ts',
          available: true,
          media_url: sampleUrl('orbit-solver.ts'),
          is_preferred: true,
          order_index: 0,
          created_at: NOW - 10 * DAY - 20 * HOUR,
          updated_at: NOW - 10 * DAY - 20 * HOUR
        }
      ],
      tags: [TAGS.engineering]
    },
    {
      id: 'res-kingfisher',
      title: '枝头小憩的林鸟剪影',
      kind: ResourceKind.ResourceKindImage,
      size_bytes: 19456,
      manual: true,
      note: '简洁留白的枝头小鸟，浅景深让主体一眼聚焦。',
      created_at: NOW - 12 * DAY - 4 * HOUR,
      updated_at: NOW - 12 * DAY - 4 * HOUR,
      sources: [
        {
          id: 'src-kingfisher',
          resource_id: 'res-kingfisher',
          type: SourceType.SourceTypeFile,
          location: '/Users/demo/Pictures/Wildlife/kingfisher-bird.webp',
          available: true,
          media_url: sampleUrl('kingfisher-bird.webp'),
          thumbnail_url: sampleUrl('kingfisher-bird.webp'),
          is_preferred: true,
          order_index: 0,
          width: 760,
          height: 600,
          created_at: NOW - 12 * DAY - 4 * HOUR,
          updated_at: NOW - 12 * DAY - 4 * HOUR
        }
      ],
      tags: [TAGS.wildlife, TAGS.soundscape]
    },
    {
      id: 'res-golden-dunes',
      title: '暮色沙丘的蜿蜒光影线',
      kind: ResourceKind.ResourceKindImage,
      size_bytes: 25600,
      manual: true,
      note: '4:3 黄金时刻沙漠脊线，明暗交界如雕塑般利落。',
      created_at: NOW - 13 * DAY - 17 * HOUR,
      updated_at: NOW - 13 * DAY - 17 * HOUR,
      sources: [
        {
          id: 'src-golden-dunes',
          resource_id: 'res-golden-dunes',
          type: SourceType.SourceTypeFile,
          location: '/Users/demo/Pictures/Desert/golden-dunes.webp',
          available: true,
          media_url: sampleUrl('golden-dunes.webp'),
          thumbnail_url: sampleUrl('golden-dunes.webp'),
          is_preferred: true,
          order_index: 0,
          width: 800,
          height: 600,
          created_at: NOW - 13 * DAY - 17 * HOUR,
          updated_at: NOW - 13 * DAY - 17 * HOUR
        }
      ],
      tags: [TAGS.nature, TAGS.visual]
    },
    {
      id: 'res-rain-audio',
      title: '午后窗边细雨白噪音',
      kind: ResourceKind.ResourceKindAudio,
      size_bytes: 298400,
      manual: true,
      note: '细密柔和的自然雨声环境音，阅读长文时很舒服。',
      created_at: NOW - 15 * DAY - 3 * HOUR,
      updated_at: NOW - 15 * DAY - 3 * HOUR,
      sources: [
        {
          id: 'src-rain-audio',
          resource_id: 'res-rain-audio',
          type: SourceType.SourceTypeURL,
          location: PUBLIC_MEDIA.audioRainWindow,
          available: true,
          media_url: PUBLIC_MEDIA.audioRainWindow,
          is_preferred: true,
          order_index: 0,
          duration_ms: 14000,
          created_at: NOW - 15 * DAY - 3 * HOUR,
          updated_at: NOW - 15 * DAY - 3 * HOUR
        }
      ],
      tags: [TAGS.soundscape, TAGS.reading]
    },
    {
      id: 'res-mcp-config',
      title: '客户端 MCP 配置文件 (mcp-config.json)',
      kind: ResourceKind.ResourceKindJSON,
      size_bytes: 312,
      manual: true,
      note: '本地回环地址 127.0.0.1:38415 的标准 Streamable HTTP 配置示例。',
      created_at: NOW - 16 * DAY - 10 * HOUR,
      updated_at: NOW - 16 * DAY - 10 * HOUR,
      sources: [
        {
          id: 'src-mcp-config',
          resource_id: 'res-mcp-config',
          type: SourceType.SourceTypeFile,
          location: '/Users/demo/.config/interweave/mcp-config.json',
          available: true,
          media_url: sampleUrl('mcp-config.json'),
          is_preferred: true,
          order_index: 0,
          created_at: NOW - 16 * DAY - 10 * HOUR,
          updated_at: NOW - 16 * DAY - 10 * HOUR
        }
      ],
      tags: [TAGS.mcp, TAGS.ai]
    },
    {
      id: 'res-deep-ocean',
      title: '深海浪纹与幽蓝海面',
      kind: ResourceKind.ResourceKindImage,
      size_bytes: 23552,
      manual: true,
      note: '极简海面质感与微妙波光，常拿来参考暗蓝系渐变。',
      created_at: NOW - 18 * DAY - 7 * HOUR,
      updated_at: NOW - 18 * DAY - 7 * HOUR,
      sources: [
        {
          id: 'src-deep-ocean',
          resource_id: 'res-deep-ocean',
          type: SourceType.SourceTypeFile,
          location: '/Users/demo/Pictures/Coast/humpback-whale.webp',
          available: true,
          media_url: sampleUrl('humpback-whale.webp'),
          thumbnail_url: sampleUrl('humpback-whale.webp'),
          is_preferred: true,
          order_index: 0,
          width: 920,
          height: 560,
          created_at: NOW - 18 * DAY - 7 * HOUR,
          updated_at: NOW - 18 * DAY - 7 * HOUR
        }
      ],
      tags: [TAGS.coast, TAGS.design]
    },
    {
      id: 'res-wild-video',
      title: '原野生态与自然光影纪实',
      kind: ResourceKind.ResourceKindVideo,
      size_bytes: 5124800,
      manual: true,
      note: '高清公开自然生态影像片段，搭配轻快剪辑节奏。',
      created_at: NOW - 20 * DAY - 12 * HOUR,
      updated_at: NOW - 20 * DAY - 12 * HOUR,
      sources: [
        {
          id: 'src-wild-video',
          resource_id: 'res-wild-video',
          type: SourceType.SourceTypeURL,
          location: PUBLIC_MEDIA.videoWild,
          available: true,
          media_url: PUBLIC_MEDIA.videoWild,
          thumbnail_url: sampleUrl('autumn-deer.webp'),
          is_preferred: true,
          order_index: 0,
          width: 1920,
          height: 1080,
          duration_ms: 16000,
          created_at: NOW - 20 * DAY - 12 * HOUR,
          updated_at: NOW - 20 * DAY - 12 * HOUR
        }
      ],
      tags: [TAGS.wildlife, TAGS.footage]
    },
    {
      id: 'res-arch-notes',
      title: '本地优先架构与文件监听笔记',
      kind: ResourceKind.ResourceKindDocument,
      size_bytes: 2140,
      manual: true,
      note: '记录 inode 追踪、跨平台文件移动静默跟随与零侵入索引设计。',
      created_at: NOW - 22 * DAY - 5 * HOUR,
      updated_at: NOW - 22 * DAY - 5 * HOUR,
      sources: [
        {
          id: 'src-arch-notes',
          resource_id: 'res-arch-notes',
          type: SourceType.SourceTypeFile,
          location: '/Users/demo/Notes/architecture-notes.md',
          available: true,
          media_url: sampleUrl('architecture-notes.md'),
          is_preferred: true,
          order_index: 0,
          created_at: NOW - 22 * DAY - 5 * HOUR,
          updated_at: NOW - 22 * DAY - 5 * HOUR
        },
        {
          id: 'src-arch-web',
          resource_id: 'res-arch-notes',
          type: SourceType.SourceTypeURL,
          location: 'https://www.inkandswitch.com/local-first/',
          available: true,
          is_preferred: false,
          order_index: 1,
          created_at: NOW - 22 * DAY - 5 * HOUR,
          updated_at: NOW - 22 * DAY - 5 * HOUR
        }
      ],
      tags: [TAGS.engineering, TAGS.reading]
    },
    {
      id: 'res-fern-dewdrops',
      title: '林冠晨光穿透翠绿林叶',
      kind: ResourceKind.ResourceKindImage,
      size_bytes: 156672,
      manual: true,
      note: '正方构图的森林穹顶光束，自然绿意非常舒缓。',
      created_at: NOW - 24 * DAY - 15 * HOUR,
      updated_at: NOW - 24 * DAY - 15 * HOUR,
      sources: [
        {
          id: 'src-fern-dewdrops',
          resource_id: 'res-fern-dewdrops',
          type: SourceType.SourceTypeFile,
          location: '/Users/demo/Pictures/Botany/fern-dewdrops.webp',
          available: true,
          media_url: sampleUrl('fern-dewdrops.webp'),
          thumbnail_url: sampleUrl('fern-dewdrops.webp'),
          is_preferred: true,
          order_index: 0,
          width: 720,
          height: 720,
          created_at: NOW - 24 * DAY - 15 * HOUR,
          updated_at: NOW - 24 * DAY - 15 * HOUR
        }
      ],
      tags: [TAGS.botany]
    },
    {
      id: 'res-mountain-sunrise',
      title: '云海翻涌的破晓山脊',
      kind: ResourceKind.ResourceKindImage,
      size_bytes: 68608,
      manual: true,
      note: '薄雾从谷底缓缓升起，暖金晨曦刚好掠过山脊线。',
      created_at: NOW - 26 * DAY - 9 * HOUR,
      updated_at: NOW - 26 * DAY - 9 * HOUR,
      sources: [
        {
          id: 'src-mountain-sunrise',
          resource_id: 'res-mountain-sunrise',
          type: SourceType.SourceTypeFile,
          location: '/Users/demo/Pictures/Alpine/mountain-cabin.webp',
          available: true,
          media_url: sampleUrl('mountain-cabin.webp'),
          thumbnail_url: sampleUrl('mountain-cabin.webp'),
          is_preferred: true,
          order_index: 0,
          width: 860,
          height: 580,
          created_at: NOW - 26 * DAY - 9 * HOUR,
          updated_at: NOW - 26 * DAY - 9 * HOUR
        }
      ],
      tags: [TAGS.nature, TAGS.coast]
    },
    {
      id: 'res-ocean-cliffs',
      title: '晴日白浪与浅蓝海岸线',
      kind: ResourceKind.ResourceKindImage,
      size_bytes: 39936,
      manual: true,
      note: '清爽通透的海岸蓝白配色，用于浅色界面留白参考。',
      created_at: NOW - 28 * DAY - 4 * HOUR,
      updated_at: NOW - 28 * DAY - 4 * HOUR,
      sources: [
        {
          id: 'src-ocean-cliffs',
          resource_id: 'res-ocean-cliffs',
          type: SourceType.SourceTypeFile,
          location: '/Users/demo/Pictures/Coast/ocean-cliffs.webp',
          available: true,
          media_url: sampleUrl('ocean-cliffs.webp'),
          thumbnail_url: sampleUrl('ocean-cliffs.webp'),
          is_preferred: true,
          order_index: 0,
          width: 880,
          height: 580,
          created_at: NOW - 28 * DAY - 4 * HOUR,
          updated_at: NOW - 28 * DAY - 4 * HOUR
        }
      ],
      tags: [TAGS.coast, TAGS.visual]
    },
    {
      id: 'res-editorial-manifesto',
      title: '数字花园与扁平知识网络手记',
      kind: ResourceKind.ResourceKindDocument,
      size_bytes: 1380,
      manual: true,
      note: '为什么用语义标签替代深层文件夹，让跨领域灵感自然相连。',
      created_at: NOW - 30 * DAY - 11 * HOUR,
      updated_at: NOW - 30 * DAY - 11 * HOUR,
      sources: [
        {
          id: 'src-editorial-manifesto',
          resource_id: 'res-editorial-manifesto',
          type: SourceType.SourceTypeFile,
          location: '/Users/demo/Notes/reading/editorial-manifesto.md',
          available: true,
          media_url: sampleUrl('editorial-manifesto.md'),
          is_preferred: true,
          order_index: 0,
          created_at: NOW - 30 * DAY - 11 * HOUR,
          updated_at: NOW - 30 * DAY - 11 * HOUR
        }
      ],
      tags: [TAGS.reading, TAGS.design]
    },

    // =========================================================================
    // 外环彗星（未贴标签的随手收藏，保留有机生长空间）
    // =========================================================================
    {
      id: 'res-comet-mcp-spec',
      title: 'Model Context Protocol 官方规范文档',
      kind: ResourceKind.ResourceKindWeb,
      size_bytes: 0,
      manual: true,
      note: '待整理：Streamable HTTP 传输层与工具发现协议参考。',
      created_at: NOW - 3 * DAY - 2 * HOUR,
      updated_at: NOW - 3 * DAY - 2 * HOUR,
      sources: [
        {
          id: 'src-comet-mcp-spec',
          resource_id: 'res-comet-mcp-spec',
          type: SourceType.SourceTypeURL,
          location: 'https://modelcontextprotocol.io/specification',
          available: true,
          is_preferred: true,
          order_index: 0,
          created_at: NOW - 3 * DAY - 2 * HOUR,
          updated_at: NOW - 3 * DAY - 2 * HOUR
        }
      ],
      tags: []
    },
    {
      id: 'res-comet-natgeo',
      title: '国家地理 · 年度自然摄影精选',
      kind: ResourceKind.ResourceKindWeb,
      size_bytes: 0,
      manual: true,
      note: '周末慢慢翻看的自然与野生动物摄影合集。',
      created_at: NOW - 11 * DAY - 13 * HOUR,
      updated_at: NOW - 11 * DAY - 13 * HOUR,
      sources: [
        {
          id: 'src-comet-natgeo',
          resource_id: 'res-comet-natgeo',
          type: SourceType.SourceTypeURL,
          location: 'https://www.nationalgeographic.com/photography',
          available: true,
          is_preferred: true,
          order_index: 0,
          created_at: NOW - 11 * DAY - 13 * HOUR,
          updated_at: NOW - 11 * DAY - 13 * HOUR
        }
      ],
      tags: []
    },
    {
      id: 'res-comet-wails',
      title: 'Wails v3 桌面应用架构文档',
      kind: ResourceKind.ResourceKindWeb,
      size_bytes: 0,
      manual: true,
      note: '原生窗口、系统托盘与 Go 后端绑定参考。',
      created_at: NOW - 19 * DAY - 8 * HOUR,
      updated_at: NOW - 19 * DAY - 8 * HOUR,
      sources: [
        {
          id: 'src-comet-wails',
          resource_id: 'res-comet-wails',
          type: SourceType.SourceTypeURL,
          location: 'https://v3alpha.wails.io/',
          available: true,
          is_preferred: true,
          order_index: 0,
          created_at: NOW - 19 * DAY - 8 * HOUR,
          updated_at: NOW - 19 * DAY - 8 * HOUR
        }
      ],
      tags: []
    },
    {
      id: 'res-comet-apple-hig',
      title: 'Apple Human Interface Guidelines',
      kind: ResourceKind.ResourceKindWeb,
      size_bytes: 0,
      manual: true,
      note: '窗口层级、材质与动效克制度的常备参考。',
      created_at: NOW - 33 * DAY - 6 * HOUR,
      updated_at: NOW - 33 * DAY - 6 * HOUR,
      sources: [
        {
          id: 'src-comet-apple-hig',
          resource_id: 'res-comet-apple-hig',
          type: SourceType.SourceTypeURL,
          location: 'https://developer.apple.com/design/human-interface-guidelines/',
          available: true,
          is_preferred: true,
          order_index: 0,
          created_at: NOW - 33 * DAY - 6 * HOUR,
          updated_at: NOW - 33 * DAY - 6 * HOUR
        }
      ],
      tags: []
    }
  ]
}
