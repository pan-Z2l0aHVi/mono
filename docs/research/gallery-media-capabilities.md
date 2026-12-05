# Interweave 现有媒体分类、缩略图能力与 PreviewDrawer 接口调研

- **关联 Issue**: [#807](https://github.com/pan-Z2l0aHVi/mono/issues/807)（父级 Map Issue: [#806](https://github.com/pan-Z2l0aHVi/mono/issues/806)）
- **调研范围**: `apps/interweave/backend/library/`、`apps/interweave/backend/remote/`、`apps/interweave/frontend/src/components/library/`、`apps/interweave/frontend/src/stores/library.ts`
- **基准提交**: `1c8b56b0` (`origin/main`)

---

## 执行摘要

Interweave 已经具备一套完整的**基于扩展名的展示分类体系**、**跨平台磁盘缓存缩略图管线**（含图像缩放/EXIF 矫正、macOS/Windows 原生视频抽帧、MP3/FLAC/OGG/M4A 音频内嵌封面提取与前端播放首帧回填）以及**支持图像/视频/音频的 `PreviewDrawer`**。

面向 `/gallery` 相册页（Issue #806）的直接复用与核心缺口如下：

| 能力维度 | 可直接复用 | 关键缺口（需补齐） |
| --- | --- | --- |
| **媒体分类** | 本地文件已完整区分 `image`、`video`、`audio`；URL 已支持 `image` 与 `video` | **URL 音频未分类**（扩展名与 `audio/*` MIME 均回落为 `web`）；本地文件纯靠扩展名，无 magic-byte 嗅探 |
| **缩略图与封面** | 320px JPEG 磁盘缓存 + singleflight + 离线索引 + 音频内嵌封面提取 + 视频原生抽帧/前端回填 | Linux 无原生视频抽帧；音频无内嵌封面时无统一视觉占位元数据（如波形/流派） |
| **宽高与时长元数据** | 仅在 `video` 播放时瞬时计算 `portrait`（`height > width`） | **后端库表、DTO 与抓取逻辑完全缺失 `width`、`height`、`duration` 字段**，瀑布流无法在加载前预占位计算纵横比，也无法展示/筛选时长 |
| **`PreviewDrawer`** | 支持 `image`（缩放/旋转）、`video`（横竖屏自适应/快捷键/首帧回填）、`audio`（封面+原生播放） | **不支持按外部列表顺序切换上一项/下一项**（无对应 props/emits/UI 控件/快捷键）；音频模式无键盘快捷键 |

---

## 一、`ResourceKind`、文件扩展名与 MIME 识别规则

### 1.1 `ResourceKind` 闭集词汇

`ResourceKind` 定义于 [`apps/interweave/backend/library/storage/models.go`](../../apps/interweave/backend/library/storage/models.go)（L66–L77），并在 [`apps/interweave/backend/library/service/types.go`](../../apps/interweave/backend/library/service/types.go)（L24–L35）再导出给 Wails bindings：

```go
const (
    ResourceKindImage    ResourceKind = "image"
    ResourceKindVideo    ResourceKind = "video"
    ResourceKindAudio    ResourceKind = "audio"
    ResourceKindDocument ResourceKind = "document"
    ResourceKindArchive  ResourceKind = "archive"
    ResourceKindWeb      ResourceKind = "web"
    ResourceKindJSON     ResourceKind = "json"
    ResourceKindFile     ResourceKind = "file"
)
```

该字段**不持久化到 SQLite**，而是在装配 `ResourceView` 时由 `resourceViewMetadata(sources)`（[`resource_metadata.go`](../../apps/interweave/backend/library/core/resource_metadata.go) L143–L182）从**首选 Source**（`IsPreferred == true`，异常旧数据回退 `sources[0]`）动态派生。前端 [`stores/library.ts`](../../apps/interweave/frontend/src/stores/library.ts)（L25）将其扩展为 `ResourceKind = ResourceDTOKind | 'unknown'` 以兼容异常值。

### 1.2 本地文件（`SourceTypeFile`）分类规则

本地文件通过 `core.ResourceKindForFile(location)`（[`resource_metadata.go`](../../apps/interweave/backend/library/core/resource_metadata.go) L185–L203）判定：**仅取 `strings.ToLower(filepath.Ext(location))` 查表 `resourceKindByExtension`，不读取文件内容或 magic bytes**；未收录扩展名一律归入 `file`。

多媒体相关扩展名清单如下（`resource_metadata.go` L17–L58）：

| `ResourceKind` | 收录扩展名（共 36 个） |
| --- | --- |
| `image`（13 个） | `.avif`, `.bmp`, `.gif`, `.heic`, `.heif`, `.ico`, `.jpeg`, `.jpg`, `.png`, `.svg`, `.tif`, `.tiff`, `.webp` |
| `video`（11 个） | `.3gp`, `.avi`, `.flv`, `.m4v`, `.mkv`, `.mov`, `.mp4`, `.mpeg`, `.mpg`, `.webm`, `.wmv` |
| `audio`（12 个） | `.aac`, `.aif`, `.aiff`, `.alac`, `.flac`, `.m4a`, `.mp3`, `.oga`, `.ogg`, `.opus`, `.wav`, `.wma` |

前端 [`presentation.ts`](../../apps/interweave/frontend/src/components/library/presentation.ts)（L117–L235）维护了与后端逐项对齐的 `EXTENSION_KIND_MAP` 与 `inferResourceKindFromPath()`，仅用于尚未走后端探测的路径（如待导入列表）做图标兜底。

### 1.3 HTTP 媒体流响应 MIME 识别

当本地文件通过 AssetServer（`/resource-media/<sourceID>`）或 Windows `LocalServer` 提供原始字节流时，[`media/handler.go`](../../apps/interweave/backend/library/media/handler.go)（L402–L405）使用 Go 标准库 `mime.TypeByExtension(filepath.Ext(location))` 设置响应头 `Content-Type`，再交由 `http.ServeContent` 处理（支持 HTTP `Range` 请求）。

### 1.4 URL 媒体（`SourceTypeURL`）分类规则

URL Source 由 `core.resourceKindForURL(source)`（[`resource_metadata.go`](../../apps/interweave/backend/library/core/resource_metadata.go) L208–L229）判定，采用**“URL 路径扩展名优先，`Content-Type` 兜底”**两级策略：

1. **路径扩展名优先**：`url.Parse(location)` 提取 `filepath.Ext(parsed.Path)` 小写后查 `resourceKindByExtension`，**仅当结果为 `image` 或 `video` 时直接返回**（`.html`/`.json` 等不归为文档/JSON）。
2. **`Content-Type` 兜底**：反序列化 `source.MetadataJSON` 为 `remote.URLMetadata`（由 [`remote/metadata.go`](../../apps/interweave/backend/remote/metadata.go) L57–L104 `FetchURL` 在纳入或刷新时通过 `mime.ParseMediaType` 规范化写入 `ContentType`），**仅匹配**：
   - `strings.HasPrefix(metadata.ContentType, "image/")` → `ResourceKindImage`
   - `strings.HasPrefix(metadata.ContentType, "video/")` → `ResourceKindVideo`
3. **默认回落**：其余所有 URL 一律归为 `ResourceKindWeb`。

#### 分类规则关键缺口
- **URL 音频完全缺失**：`resourceKindForURL` 的扩展名 `switch` 与 `Content-Type` 前缀匹配均**未包含 `audio`**。直链音频 URL（如 `.mp3` 或响应 `Content-Type: audio/mpeg`）会被分类为 `web`；进而 [`service/convert.go`](../../apps/interweave/backend/library/service/convert.go)（L117–L120）只为 `image`/`video` 类型的 URL Source 填充 `ThumbnailURL`，[`preview.ts`](../../apps/interweave/frontend/src/components/library/preview.ts)（L128–L133）也只拦截 `image`/`video` 类型的 URL，导致 URL 音频落入 `iframe` 网页预览。
- **扩展名遗漏风险**：本地文件无 magic-byte 嗅探；常见相机 RAW（`.cr2`, `.nef`, `.arw`, `.dng`）、动态图（`.apng`）、无损/流媒体音频（`.ape`, `.dsf`, `.wv`）或视频封装（`.ts`, `.m2ts`, `.rmvb`）目前均会归为 `file`。

---

## 二、缩略图、首帧、音频封面与媒体元数据能力现状

### 2.1 缩略图生成与路由架构

缩略图子系统由 [`media/thumbnails.go`](../../apps/interweave/backend/library/media/thumbnails.go) 与 [`media/handler.go`](../../apps/interweave/backend/library/media/handler.go) 实现：

- **HTTP 路由**：
  - 正式资源：`GET / HEAD / POST /resource-thumbnail/<sourceID>`（`ThumbnailPathPrefix`）
  - 待添加文件：`GET / HEAD /pending-resource-thumbnail/<token>`（`PendingThumbnailPathPrefix`）
  - 仅允许 `isThumbnailMediaKind(kind)` 为 `image`、`video`、`audio` 的资源（`handler.go` L170–L172）。
- **统一输出规格**：最长边 `thumbnailMaxEdge = 320` px（只缩小不放大），JPEG 质量 `thumbnailJPEGQuality = 82`（`thumbnails.go` L47–L50；与前端 [`thumbnail.ts`](../../apps/interweave/frontend/src/components/library/thumbnail.ts) L3–L4 的 `THUMBNAIL_MAX_EDGE = 320`、`THUMBNAIL_JPEG_QUALITY = 0.82` 保持一致）。

各媒体类型的缩略图提取路径（`buildFileThumbnail`，`thumbnails.go` L547–L587）：

| 媒体类型 | 后端提取路径 | 平台/格式覆盖与降级 |
| --- | --- | --- |
| **图像 (`image`)** | 1. Go 解码器 `buildThumbnail`（`image/jpeg`、`png`、`gif`、`golang.org/x/image/{bmp,tiff,webp}`）+ 读取 JPEG EXIF `0x0112` Orientation 旋转矫正 + `draw.BiLinear` 缩放<br>2. 若返回 `ErrUnsupportedThumbnail`（如 HEIC/AVIF/SVG），回退 `extractNativeThumbnailFn(isVideo=false)` | - macOS: ImageIO (`iw_extract_image_thumb`)<br>- Windows: `IShellItemImageFactory::GetImage`<br>- Linux/其他: 返回 404，前端 `ResourceThumbnail.vue` 回退直接加载原图 `<img>` |
| **视频 (`video`)** | 仅走 `extractNativeThumbnailFn(isVideo=true)`：<br>- **macOS** ([`native_thumb_darwin.m`](../../apps/interweave/backend/library/media/native_thumb_darwin.m)): `AVURLAsset` + `AVAssetImageGenerator`（应用 track transform），优先抽取 `min(duration * 0.1, 1.0s)`，若 `duration >= 4s` 备选 `0.25 * duration` 否则 `0s`；内置 `16×16` 平均亮度 `<= 16.0` 纯黑帧跳过<br>- **Windows** ([`native_thumb_windows.go`](../../apps/interweave/backend/library/media/native_thumb_windows.go)): COM STA 线程池调用 `IShellItemImageFactory::GetImage`<br>- **Linux/其他** ([`native_thumb_other.go`](../../apps/interweave/backend/library/media/native_thumb_other.go)): 直接返回 `ErrUnsupportedThumbnail` | **前端机会性回填**：当 `PreviewDrawer.vue` 播放视频且 `HEAD /resource-thumbnail/<id>` 返回 `404` 时，在 `loadeddata` / `timeupdate` 时用 `<canvas>` 采样（`32×32` 平均亮度 `> 2` 判非黑帧，最多尝试 4 次、间隔 1s）导出 320px JPEG `POST` 回填至 `/resource-thumbnail/<id>`（上限 512KB，后端 `validateThumbnailJPEG` 校验宽高 `<= 1280` 且完整解码）。URL 视频若无 CORS 污染同样适用。 |
| **音频 (`audio`)** | 1. 纯 Go 内嵌封面提取 `buildAudioCoverThumbnail`（[`audio_cover.go`](../../apps/interweave/backend/library/media/audio_cover.go)）：支持 **MP3**（ID3v2.2 `PIC`、ID3v2.3/2.4 `APIC`，含 unsynchronisation 还原）、**FLAC**（`METADATA_BLOCK_PICTURE`）、**OGG/Opus**（VorbisComment `METADATA_BLOCK_PICTURE` base64）、**MP4/M4A**（ISO BMFF `moov/udta/meta/ilst/covr/data`），优先 `picType == 3`（Front Cover），头扫描上限 32 MiB、封面上限 20 MiB<br>2. 无封面或容器不支持时回退 `extractNativeThumbnailFn(isVideo=false)` | 提取失败返回 404，前端 `ResourceThumbnail.vue` 回退到音乐图标占位。 |

### 2.2 缓存、并发控制与前端版本穿透

- **磁盘命名与版本失效**：
  - 本地文件：`<sourceID>.<mtimeUnixNanoHex>-<sizeHex>.jpg`
  - 远程 URL：`<sourceID>.url-<sha256(location)[:16]>.jpg`
  - 待添加文件：`pending-thumbnails/<sha256(cleanPath + mtime + size)>.jpg`，正式入库命中同指纹时通过硬链/原子拷贝无锁转交（`handoffPendingToFormal`）。
- **并发与负缓存**：
  - `awaitBuild` 按文件指纹做引用计数 `singleflight` 去重（最后一个等待者取消时立即取消原生任务）。
  - 独立并发信号量：图片 `max(2, min(GOMAXPROCS, 4))`，视频 `max(16, GOMAXPROCS*2)`；单任务超时 `8s`。
  - 不可提取格式写入内存短负缓存 `negCache`（TTL `60s`）。
- **离线索引与清理**：
  - 原文件失效（`!source.Available`）时，`OpenCachedThumbnail` 通过内存索引 `latestBySource` O(1) 命中最近缓存。
  - 应用启动时 `StartPrune` 异步清理已删除 Source 或旧版本缩略图；`NewThumbnailStore` 与 `Close` 清理 `pending-thumbnails/`。
- **HTTP 与前端缓存协同**：
  - 成功响应带强 `ETag` 与 `Cache-Control: no-cache`；错误响应带 `Cache-Control: no-store`（防止 404 被 WebView 缓存后阻塞回填）。
  - 前端 [`thumbnailState.ts`](../../apps/interweave/frontend/src/components/library/thumbnailState.ts) 维护会话级 `knownCachedKeys`、`attemptedBackfillKeys` 与响应式 `thumbnailVersions`（回填 204 后递增并给 URL 拼 `?v=N` 穿透缓存）。

### 2.3 宽/高/时长（`width` / `height` / `duration`）元数据现状与缺口

经全量检索 `apps/interweave/backend/library/` 与 `apps/interweave/frontend/src/`：

1. **数据库与 DTO 完全缺失**：[`storage/db.go`](../../apps/interweave/backend/library/storage/db.go) 的 `resources` / `sources` 表、[`service/types.go`](../../apps/interweave/backend/library/service/types.go) 的 `SourceDTO` / `SourceMetadataDTO` / `ResourceDTO` **均无 `width`、`height`、`duration`（或 `aspect_ratio`）字段**。
2. **提取过程中即用即弃**：
   - `thumbnails.go`（L993）调用过 `image.DecodeConfig` 读取图像宽高，但未保存；
   - `native_thumb_darwin.m`（L214–L217）在抽帧时通过 `AVURLAsset` 加载过 `duration`（仅用于计算抽帧时间点），未返回给 Go 层；
   - 前端 [`PreviewImage.vue`](../../apps/interweave/frontend/src/components/library/PreviewImage.vue)（L146）读取 `naturalWidth` / `naturalHeight`，[`PreviewDrawer.vue`](../../apps/interweave/frontend/src/components/library/PreviewDrawer.vue)（L508–L511）读取 `video.videoWidth` / `video.videoHeight`，均只用于当前视图变换或设置 `portrait: height > width`，未回写后端。
3. **对相册页（Issue #806）的影响**：
   - 瀑布流（Masonry）若无预设 `width/height`，首屏无法在缩略图加载完成前计算卡片占位高度，易引发滚动跳动与布局重排；
   - 无法直接支持视频/音频时长角标展示，也无法按分辨率、横竖屏或时长进行筛选与排序。

---

## 三、`PreviewDrawer.vue` 接口与能力盘点

源码位置：[`apps/interweave/frontend/src/components/library/PreviewDrawer.vue`](../../apps/interweave/frontend/src/components/library/PreviewDrawer.vue)，状态机由 [`previewSession.ts`](../../apps/interweave/frontend/src/components/library/previewSession.ts) 与 [`preview.ts`](../../apps/interweave/frontend/src/components/library/preview.ts) 驱动。

### 3.1 Props 与 Emits 契约

**Props**（`PreviewDrawer.vue` L60–L74）：

| Prop | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `open` | `boolean` | 是 | 控制抽屉开关 |
| `resource` | `ResourceView \| null` | 是 | 当前预览的单个资源对象 |
| `mobile` | `boolean` | 是 | 移动端切换为 `placement="bottom"`（`80vh`），桌面端为 `right`（`max(60vw, 320px)`） |
| `openExternal` | `(target: string) => Promise<void>` | 是 | 外跳系统默认应用/浏览器回调 |
| `saveThumbnail` | `((thumbnailUrl: string, jpeg: Blob) => Promise<boolean \| void>) \| null` | 否 | 视频首帧回填上传钩子，缺省时直接 `fetch(thumbnailUrl, { method: 'POST', body: jpeg })` |
| `resolveDefaultOpenWith` | `(resource: ResourceView) => Promise<string>` | 否 | 解析「打开方式」默认应用名 |
| `resolveDefaultOpenWithIcon` | `(resource: ResourceView) => Promise<string \| null>` | 否 | 解析「打开方式」默认应用图标 data URL |
| `fileManagerIconUrl` | `string \| null` | 否 | 系统文件管理器图标 data URL |

**Emits**（`PreviewDrawer.vue` L81–L88）：

- `'update:open': [value: boolean]`
- `recover: [source: ResourceSourceView]`
- `detail: [resource: ResourceView]`
- `showInFileManager: [source: ResourceSourceView]`
- `copy: [resource: ResourceView]`
- `copyLocation: [source: ResourceSourceView]`

### 3.2 多媒体播放与预览支持现状

`resolvePreviewTarget`（`preview.ts` L117–L157）将资源分派为 8 种 `PreviewMode`：`image`、`video`、`audio`、`text`、`markdown`、`code`、`url`、`empty`。其中多媒体模式行为如下：

- **图像（`image`）**：
  - 适用：可用本地图像文件 + 直链 `image` URL（直接以 `source.location` 作为 `<img src>`，不经后端代理）。
  - 能力：封装 [`PreviewImage.vue`](../../apps/interweave/frontend/src/components/library/PreviewImage.vue)，提供缩放（放大/缩小按钮 + 滚轮/双指/双击）、旋转（±90°）、拖拽与复原控制组；加载状态与错误回退（「找回资源」或「在默认应用中打开」）。
- **视频（`video`）**：
  - 适用：可用本地视频文件 + 直链 `video` URL（直接使用 `source.location`）。
  - 能力：原生 `<video controls controlslist="nodownload" autoplay playsinline preload="auto">`；根据 `loadedmetadata` 读 `videoWidth`/`videoHeight` 自适应横竖屏尺寸（`h-full w-auto` vs `h-auto w-full`）；就绪后自动 `focus()` 并绑定键盘快捷键：
    - `Space` / `k`：播放/暂停
    - `ArrowLeft` / `ArrowRight`：快退 / 快进 5s
    - `j` / `l`：快退 / 快进 10s
    - `Home` / `End`：跳至开头 / 结尾
  - 联动：触发 2.1 节所述视频首帧机会性回填。
- **音频（`audio`）**：
  - 适用：**仅支持可用本地音频文件**（URL 音频因未在后端分类而落入 `url` iframe）。
  - 能力：居中展示 96px 圆角 `ResourceThumbnail`（显示内嵌封面或音乐图标）+ `web-ui-middle-ellipsis` 标题 + 原生 `<audio controls controlslist="nodownload" autoplay preload="auto">`。
  - 缺口：无音频专属快捷键（`handleVideoShortcutKeydown` 仅在 `state.kind === 'video'` 时生效）。

### 3.3 上一项 / 下一项切换接口现状

**当前完全不支持上下项切换**：

1. **接口缺失**：`PreviewDrawer.vue` 仅接收单个 `resource: ResourceView | null`，不存在 `hasPrev` / `hasNext` / `canNavigate` 等 props，也没有 `prev` / `next` / `navigate` 等 emits。现有调用方（[`pages/library/index.vue`](../../apps/interweave/frontend/src/pages/library/index.vue) L697、[`pages/map/index.vue`](../../apps/interweave/frontend/src/pages/map/index.vue) L583）均只传入单条 `selectedResource`。
2. **UI 与快捷键缺失**：抽屉内除右下角「更多操作」菜单与图像控制组外无上下项切换按钮；`ArrowLeft` / `ArrowRight` 在视频播放态已被占用为 ±5s 进度跳转（`PreviewDrawer.vue` L413–L422），未来在相册中为 `PreviewDrawer` 增加切项快捷键时需注意与视频焦点态的按键冲突（例如视频态保留 `ArrowLeft`/`ArrowRight` 寻址，或改用 `[`/`]`、`PageUp`/`PageDown` 等）。
3. **状态重置可复用**：`PreviewDrawer.vue` 内部以 `mediaKey`（`${source.id}|${effectiveSrc}|${location}`）作为 `<PreviewImage>`、`<video>`、`<audio>`、`<iframe>` 的 `:key`，并在 `previewSession.ts` 中通过 `generation` 递增与 `AbortController` 自动取消上一项在途加载，**一旦外部切换 `props.resource`，组件与会话状态机已能安全无缝切换**，无需重写内部生命周期清理逻辑。
