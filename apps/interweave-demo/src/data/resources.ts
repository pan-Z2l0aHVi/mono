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
const HOUR = 3600
const DAY = 86400

const TAGS: Record<string, TagDTO> = {
  design: { id: 'tag-design', name: '设计系统', created_at: NOW - 30 * DAY, color: TagColor.TagColorBlue },
  visual: { id: 'tag-visual', name: '视觉灵感', created_at: NOW - 29 * DAY, color: TagColor.TagColorPurple },
  architecture: { id: 'tag-arch', name: '架构笔记', created_at: NOW - 28 * DAY, color: TagColor.TagColorEmerald },
  frontend: { id: 'tag-fe', name: '前端工程', created_at: NOW - 27 * DAY, color: TagColor.TagColorCyan },
  motion: { id: 'tag-motion', name: '动效研究', created_at: NOW - 26 * DAY, color: TagColor.TagColorPink },
  audio: { id: 'tag-audio', name: '氛围声景', created_at: NOW - 25 * DAY, color: TagColor.TagColorAmber },
  reading: { id: 'tag-reading', name: '延伸阅读', created_at: NOW - 24 * DAY, color: TagColor.TagColorIndigo },
  travel: { id: 'tag-travel', name: '建筑摄影', created_at: NOW - 23 * DAY, color: TagColor.TagColorTeal }
}

export function createInitialDemoResources(): ResourceDTO[] {
  const nebulaUrl = resolveSampleUrl('samples/nebula-concept.webp')
  const paletteUrl = resolveSampleUrl('samples/ui-palette-study.webp')
  const kyotoUrl = resolveSampleUrl('samples/kyoto-pavilion.webp')
  const typoUrl = resolveSampleUrl('samples/typography-grid.webp')
  const fjordUrl = resolveSampleUrl('samples/nordic-fjord.webp')
  const reelUrl = resolveSampleUrl('samples/motion-reel.mp4')
  const reelPosterUrl = resolveSampleUrl('samples/motion-reel-poster.webp')
  const audioUrl = resolveSampleUrl('samples/ambient-focus.wav')
  const mdUrl = resolveSampleUrl('samples/architecture-notes.md')
  const tsUrl = resolveSampleUrl('samples/orbit-solver.ts')
  const jsonUrl = resolveSampleUrl('samples/design-tokens.json')

  return [
    {
      id: 'res-nebula',
      title: '深空星云配色概念图',
      kind: ResourceKind.ResourceKindImage,
      size_bytes: 8294,
      manual: true,
      note: '用于星系图谱暗色画布的背景光晕与对比度参考。',
      created_at: NOW - 2 * HOUR,
      updated_at: NOW - 2 * HOUR,
      sources: [
        {
          id: 'src-nebula',
          resource_id: 'res-nebula',
          type: SourceType.SourceTypeFile,
          location: '/Users/demo/Pictures/interweave/nebula-concept.webp',
          available: true,
          media_url: nebulaUrl,
          thumbnail_url: nebulaUrl,
          is_preferred: true,
          order_index: 0,
          width: 960,
          height: 600,
          created_at: NOW - 2 * HOUR,
          updated_at: NOW - 2 * HOUR
        }
      ],
      tags: [TAGS.visual, TAGS.design, TAGS.motion]
    },
    {
      id: 'res-palette',
      title: '语义色板与对比度标尺',
      kind: ResourceKind.ResourceKindImage,
      size_bytes: 4198,
      manual: true,
      note: '校验浅色与深色两套主题下的强调色前景色对比度。',
      created_at: NOW - 5 * HOUR,
      updated_at: NOW - 5 * HOUR,
      sources: [
        {
          id: 'src-palette',
          resource_id: 'res-palette',
          type: SourceType.SourceTypeFile,
          location: '/Users/demo/Design/tokens/ui-palette-study.webp',
          available: true,
          media_url: paletteUrl,
          thumbnail_url: paletteUrl,
          is_preferred: true,
          order_index: 0,
          width: 640,
          height: 880,
          created_at: NOW - 5 * HOUR,
          updated_at: NOW - 5 * HOUR
        }
      ],
      tags: [TAGS.design, TAGS.frontend]
    },
    {
      id: 'res-reel',
      title: '轨道过渡动效样片',
      kind: ResourceKind.ResourceKindVideo,
      size_bytes: 101376,
      manual: true,
      note: '2 秒循环短片，展示相机聚焦恒星时的阻尼曲线。',
      created_at: NOW - 8 * HOUR,
      updated_at: NOW - 8 * HOUR,
      sources: [
        {
          id: 'src-reel',
          resource_id: 'res-reel',
          type: SourceType.SourceTypeFile,
          location: '/Users/demo/Movies/interweave/motion-reel.mp4',
          available: true,
          media_url: reelUrl,
          thumbnail_url: reelPosterUrl,
          is_preferred: true,
          order_index: 0,
          width: 640,
          height: 360,
          duration_ms: 2000,
          created_at: NOW - 8 * HOUR,
          updated_at: NOW - 8 * HOUR
        }
      ],
      tags: [TAGS.motion, TAGS.visual]
    },
    {
      id: 'res-arch-md',
      title: 'Interweave 架构设计笔记',
      kind: ResourceKind.ResourceKindDocument,
      size_bytes: 612,
      manual: true,
      note: '记录资源库、画廊与星系图三视图的核心分层约束。',
      created_at: NOW - 1 * DAY,
      updated_at: NOW - 1 * DAY,
      sources: [
        {
          id: 'src-arch-md',
          resource_id: 'res-arch-md',
          type: SourceType.SourceTypeFile,
          location: '/Users/demo/Notes/interweave/architecture-notes.md',
          available: true,
          media_url: mdUrl,
          is_preferred: true,
          order_index: 0,
          created_at: NOW - 1 * DAY,
          updated_at: NOW - 1 * DAY
        }
      ],
      tags: [TAGS.architecture, TAGS.frontend]
    },
    {
      id: 'res-orbit-ts',
      title: '开普勒轨道求解器 (orbit-solver.ts)',
      kind: ResourceKind.ResourceKindJSON,
      size_bytes: 540,
      manual: true,
      note: '用于验证连续时钟下椭圆轨道坐标求值的纯 TypeScript 模块。',
      created_at: NOW - 2 * DAY,
      updated_at: NOW - 2 * DAY,
      sources: [
        {
          id: 'src-orbit-ts',
          resource_id: 'res-orbit-ts',
          type: SourceType.SourceTypeFile,
          location: '/Users/demo/Code/interweave/orbit-solver.ts',
          available: true,
          media_url: tsUrl,
          is_preferred: true,
          order_index: 0,
          created_at: NOW - 2 * DAY,
          updated_at: NOW - 2 * DAY
        }
      ],
      tags: [TAGS.frontend, TAGS.architecture, TAGS.motion]
    },
    {
      id: 'res-tokens-json',
      title: '设计 Token 规范 (design-tokens.json)',
      kind: ResourceKind.ResourceKindJSON,
      size_bytes: 342,
      manual: true,
      note: '包含强调色、表面层级与缓动曲线的 JSON 配置文件。',
      created_at: NOW - 3 * DAY,
      updated_at: NOW - 3 * DAY,
      sources: [
        {
          id: 'src-tokens-json',
          resource_id: 'res-tokens-json',
          type: SourceType.SourceTypeFile,
          location: '/Users/demo/Design/tokens/design-tokens.json',
          available: true,
          media_url: jsonUrl,
          is_preferred: true,
          order_index: 0,
          created_at: NOW - 3 * DAY,
          updated_at: NOW - 3 * DAY
        }
      ],
      tags: [TAGS.design, TAGS.frontend]
    },
    {
      id: 'res-kyoto',
      title: '京都木构光影切片',
      kind: ResourceKind.ResourceKindImage,
      size_bytes: 7065,
      manual: false,
      note: '暖色调建筑摄影参考，适合检验画廊方图比例排版。',
      created_at: NOW - 4 * DAY,
      updated_at: NOW - 4 * DAY,
      sources: [
        {
          id: 'src-kyoto',
          resource_id: 'res-kyoto',
          type: SourceType.SourceTypeFile,
          location: '/Users/demo/Pictures/travel/kyoto-pavilion.webp',
          available: true,
          media_url: kyotoUrl,
          thumbnail_url: kyotoUrl,
          is_preferred: true,
          order_index: 0,
          width: 720,
          height: 720,
          created_at: NOW - 4 * DAY,
          updated_at: NOW - 4 * DAY
        }
      ],
      tags: [TAGS.travel, TAGS.visual]
    },
    {
      id: 'res-typo',
      title: '瑞士网格排版海报研究',
      kind: ResourceKind.ResourceKindImage,
      size_bytes: 4812,
      manual: true,
      note: '纵向高宽比排版参考，展示画廊瀑布流错落感。',
      created_at: NOW - 5 * DAY,
      updated_at: NOW - 5 * DAY,
      sources: [
        {
          id: 'src-typo',
          resource_id: 'res-typo',
          type: SourceType.SourceTypeFile,
          location: '/Users/demo/Design/posters/typography-grid.webp',
          available: true,
          media_url: typoUrl,
          thumbnail_url: typoUrl,
          is_preferred: true,
          order_index: 0,
          width: 600,
          height: 800,
          created_at: NOW - 5 * DAY,
          updated_at: NOW - 5 * DAY
        }
      ],
      tags: [TAGS.design, TAGS.visual]
    },
    {
      id: 'res-fjord',
      title: '北欧峡湾晨雾色卡',
      kind: ResourceKind.ResourceKindImage,
      size_bytes: 6656,
      manual: false,
      note: '冷青与深蓝过渡的自然配色灵感。',
      created_at: NOW - 6 * DAY,
      updated_at: NOW - 6 * DAY,
      sources: [
        {
          id: 'src-fjord',
          resource_id: 'res-fjord',
          type: SourceType.SourceTypeFile,
          location: '/Users/demo/Pictures/travel/nordic-fjord.webp',
          available: true,
          media_url: fjordUrl,
          thumbnail_url: fjordUrl,
          is_preferred: true,
          order_index: 0,
          width: 920,
          height: 580,
          created_at: NOW - 6 * DAY,
          updated_at: NOW - 6 * DAY
        }
      ],
      tags: [TAGS.travel, TAGS.visual]
    },
    {
      id: 'res-audio',
      title: '专注白噪和弦 (C Major 7)',
      kind: ResourceKind.ResourceKindAudio,
      size_bytes: 132344,
      manual: true,
      note: '3 秒轻柔环境音采样，可在预览抽屉内直接播放。',
      created_at: NOW - 7 * DAY,
      updated_at: NOW - 7 * DAY,
      sources: [
        {
          id: 'src-audio',
          resource_id: 'res-audio',
          type: SourceType.SourceTypeFile,
          location: '/Users/demo/Music/ambient/ambient-focus.wav',
          available: true,
          media_url: audioUrl,
          is_preferred: true,
          order_index: 0,
          duration_ms: 3000,
          created_at: NOW - 7 * DAY,
          updated_at: NOW - 7 * DAY
        }
      ],
      tags: [TAGS.audio]
    },
    {
      id: 'res-web-vue',
      title: 'Vue 3 官方文档 — 响应式进阶指南',
      kind: ResourceKind.ResourceKindWeb,
      size_bytes: null,
      manual: true,
      note: '深入理解 shallowRef 与自定义调度器在高频动画中的应用。',
      created_at: NOW - 8 * DAY,
      updated_at: NOW - 8 * DAY,
      sources: [
        {
          id: 'src-web-vue',
          resource_id: 'res-web-vue',
          type: SourceType.SourceTypeURL,
          location: 'https://vuejs.org/guide/extras/reactivity-in-depth.html',
          available: true,
          is_preferred: true,
          order_index: 0,
          metadata: {
            title: 'Reactivity in Depth | Vue.js',
            site_name: 'Vue.js',
            description: 'Vue.js - The Progressive JavaScript Framework',
            favicon_url: ''
          },
          created_at: NOW - 8 * DAY,
          updated_at: NOW - 8 * DAY
        }
      ],
      tags: [TAGS.frontend, TAGS.reading]
    },
    {
      id: 'res-web-wails',
      title: 'Wails v3 架构与跨平台桥接文档',
      kind: ResourceKind.ResourceKindWeb,
      size_bytes: null,
      manual: true,
      note: '桌面端 Go 服务与前端 TypeScript 绑定生成参考。',
      created_at: NOW - 9 * DAY,
      updated_at: NOW - 9 * DAY,
      sources: [
        {
          id: 'src-web-wails',
          resource_id: 'res-web-wails',
          type: SourceType.SourceTypeURL,
          location: 'https://v3alpha.wails.io/',
          available: true,
          is_preferred: true,
          order_index: 0,
          metadata: {
            title: 'Wails v3 Documentation',
            site_name: 'Wails',
            description: 'Build desktop applications using Go & Web Technologies',
            favicon_url: ''
          },
          created_at: NOW - 9 * DAY,
          updated_at: NOW - 9 * DAY
        }
      ],
      tags: [TAGS.architecture, TAGS.reading]
    },
    {
      id: 'res-comet-1',
      title: '待整理的灵感链接 — WebGPU 粒子模拟',
      kind: ResourceKind.ResourceKindWeb,
      size_bytes: null,
      manual: true,
      note: '尚未打标签的资源会在星系图外环以彗星形式巡航。',
      created_at: NOW - 10 * DAY,
      updated_at: NOW - 10 * DAY,
      sources: [
        {
          id: 'src-comet-1',
          resource_id: 'res-comet-1',
          type: SourceType.SourceTypeURL,
          location: 'https://webgpu.github.io/webgpu-samples/',
          available: true,
          is_preferred: true,
          order_index: 0,
          metadata: {
            title: 'WebGPU Samples',
            site_name: 'WebGPU',
            description: 'A set of WebGPU samples demonstrating the use of the WebGPU API.',
            favicon_url: ''
          },
          created_at: NOW - 10 * DAY,
          updated_at: NOW - 10 * DAY
        }
      ],
      tags: []
    },
    {
      id: 'res-comet-2',
      title: '未归档备份包 — release-assets.zip',
      kind: ResourceKind.ResourceKindArchive,
      size_bytes: 2457600,
      manual: true,
      note: '另一颗外环彗星示例，演示压缩包类型图标与无标签状态。',
      created_at: NOW - 11 * DAY,
      updated_at: NOW - 11 * DAY,
      sources: [
        {
          id: 'src-comet-2',
          resource_id: 'res-comet-2',
          type: SourceType.SourceTypeFile,
          location: '/Users/demo/Downloads/release-assets.zip',
          available: true,
          is_preferred: true,
          order_index: 0,
          created_at: NOW - 11 * DAY,
          updated_at: NOW - 11 * DAY
        }
      ],
      tags: []
    }
  ]
}
