<!-- cspell:ignore purego Pixbuf pdftoppm -->

# ADR-0015: Interweave 媒体元数据、格式探测与封面资产架构

- **Date**: 2026-12-07（2026-12-08 修订：纳入全平台统一缩略图提取、RemoteRangeProxy 安全边界与远程视频/PDF 按需抽取）
- **Status**: 已接受
- **关联**: [ADR-0007](./0007-interweave-backend.md)（后端分层与 Wails allowlist）、[ADR-0014](./0014-interweave-universe-architecture.md)（资源视图消费方）

## 背景

图片、视频、音频的宽高、时长与内嵌封面缺少单一事实来源：EXIF 方向、ISO BMFF box 遍历、音频容器时长和封面定位分散在多个模块，能力矩阵随格式增加而漂移；音频时长无法入库，视频完整性判定又把「有宽高」误当「已完整」，导致 audio-only MP4 反复探测写库。远程 URL 只抓固定头部，非 faststart 的 M4A/视频拿不到 `moov` 元数据，也无法区分「格式不支持」与「本次读取不完整」。

本 ADR 记录把格式知识收口到单一纯 Go 模块、把展示字段与封面资产分层、并明确时长权威来源后的架构取舍。

## 决策

### 1. 格式知识只存在于 internal/formatprobe

`apps/interweave/backend/internal/formatprobe` 是唯一理解媒体容器与编码格式的包，对外只保留两个核心入口与一个辅助导出：

- `Probe(io.ReaderAt, size int64) (Descriptor, bool)`：返回 `Descriptor{Width, Height, DurationMs, VideoTrack}`，`0` 表示未知。
- `ExtractArtwork(io.ReaderAt, size int64) (Artwork, bool)`：返回未验证、未解码的原始内嵌封面字节。
- `JPEGOrientation(io.Reader) uint16`：缩略图转码复用 EXIF 方向，不计入核心入口。

`size` 是调用方当前可读的范围，而不是「文件总长或未知哨兵」：本地文件传实际长度，远程传已抓取头部前缀的长度，因此同一套解析器可以处理真实文件、截断文件与远程前缀，不需要按入口分叉语义。`internal/` 不注册 Wails Service、不被前端直接调用，也不 import `core`、`storage` 或 `remote`，保持依赖无环。

`library/assets`、`library/core` 与 `remote` 只消费 `formatprobe`，不得再实现容器遍历、EXIF 解析或封面定位。

### 2. 展示字段、封面资产与缩略图策略分层

- **core** 拥有「哪些 Source 允许写入哪些字段」的产品规则：`ExpectedMetaFields(kind)` 面向 URL 与无扩展名入口，`ExpectedFileMetaFields(kind, location)` 再叠加扩展名能力；`filterMediaMeta` 在写库前裁剪容器额外输出。
- **assets** 拥有展示资产策略：多档位（`160|320|640|960|1280`）缩略图生成、缓存键、受控本机 `RemoteRangeProxy`、像素上限、内嵌封面转码与 `art-` 缓存；平台原生提取收口在独立子包 `library/assets/nativethumb`，通过窄接口注入 `ThumbnailStore`；`ThumbnailAllowed` / `ThumbnailUploadAllowed` / `DocumentThumbnailAllowed` / `URLPDFThumbnailAllowed` 是 GET、POST、pending 与 DTO 共用的单一门控。
- **remote** 只负责出站抓取与有界读取（含 `NewSSRFSafeRangeClient` 双路径 SSRF + `proxyfallback` 客户端），把字节交给 `formatprobe` 或 `RemoteRangeProxy`，不解释格式。
- `service` 只做 DTO 映射，`ThumbnailURL` 的签发经过 `ThumbnailAllowed` / `URLPDFThumbnailAllowed`，并附带 `?v=<updatedAt>` 使封面或元数据写入后缓存失效。

依赖方向为 `service → assets / core`、`assets → core / storage / formatprobe / nativethumb`、`RemoteRangeProxy → remote / proxyfallback`（不反向依赖 `ThumbnailStore` 或 `core`）、`core → storage / remote / formatprobe`、`remote → formatprobe`；`formatprobe` 不依赖任何 library 包。

### 3. 时长以后端为权威

- 音频时长按容器解析：M4A 读 `mvhd`，FLAC 读 `STREAMINFO`，WAV 仅在 `fmt` 声明的 byteRate 与 `data` 声明的长度都落在可读范围内时计算；MP3 只认头部 Xing/Info 帧数，没有 Xing 时保持未知，不按文件大小估算。
- 视频时长来自 `moov/mvhd`，与视频轨宽高解耦：audio-only MP4 也能得到时长；宽高只是 best-effort，不参与 `MetaComplete`。
- `MetaComplete(kind, meta)` 按「期望字段是否已存在」判定：图片看宽高，音频与视频看时长，文档恒为完整。`MediaMetaBackfillEligible` 排除没有纯 Go 解析能力、只能依赖原生回退的格式。
- 写入模式按入口区分：ingest 与 backfill 用 merge，手动 Refresh 用 replace 且仅在探测成功并得到至少一个期望字段时执行，打开详情与前端回写用 fill-only。前端 `ReportSourceMediaMeta` 必须携带 location，与库内不一致的迟到回写直接丢弃，后端已有值不会被覆盖。
- 进程内对同一 Source 记录一次探测尝试并带负缓存，避免不支持格式在每次启动或每次打开详情时重复抓取；不新增持久化探测状态列，`source_media_meta` 表结构保持不变。

### 4. VideoTrack 三态只服务探测阶段

`formatprobe.VideoTrack` 取 `Unknown` / `Absent` / `Present`，由 `core.MediaProbe` 承载，仅用于决定是否回退到原生视频抽帧。它不写入 `source_media_meta`，也不参与完整性判定，避免从数据库重建探测上下文时把「未知」误当「无视频轨」，或让轨道状态成为第二套持久化事实。

### 5. 内嵌封面统一进入 assets 降级链

本地与远程缩略图按 kind 与平台选择降级链（均复用 `160|320|640|960|1280` 多档位缓存与高档位本地下采样）：

- **图片**：Go 解码 → 原生内存/文件解码（macOS `CGImageSource`、Windows WIC、Linux `purego` `GdkPixbuf`）。
- **视频**：本地优先内嵌封面（MP4 `covr`、MKV `AttachedFile`）→ 平台原生视频帧（macOS `AVAssetImageGenerator`、Windows Media Foundation `IMFSourceReader`、Linux `purego` GStreamer）；远程视频经 `RemoteRangeProxy` 一次性本机端点抽 **`1280px` 主帧**落盘，再按需本地下采样，列表与相册网格 404 直接回退静态图标（仅 `PreviewDrawer` 保留单实例播放机会性 `<canvas>` POST 回填）。
- **音频**：本地与远程沿用 `formatprobe.ExtractArtwork`（`art-` 缓存）→ 本地原生 still。
- **文档**：本地优先 ZIP 内嵌封面（EPUB/OOXML/ODF）→ PDF 交由三端原生渲染（macOS `PDFKit`、Windows `Windows.Data.Pdf`、Linux 外部 `pdftoppm`），本地 Office 交由 macOS `QLThumbnailGenerator` / Windows `IShellItemImageFactory`；远程仅受控开放 PDF 直链（≤16 MiB，`%PDF-` 魔数与允许 MIME 双条件 AND 校验），同样产出 `1280px` 主帧落盘，禁止远程 Office/EPUB 下载与前端文档 `POST`。

内嵌封面提取与解码受 `artworkSem` 限制，避免视频并发任务同时解码大图；所有缩略图入口共用 64 MP 像素上限。缓存对视频与音频使用 `v2-` 盐触发存量重建，图片与文档缓存键保持稳定；远程封面使用独立 `art-` 键，`Prune` 对 URL Source 同时保留 `url-` 与 `art-`。

### 6. 文档封面按扩展名白名单开放

只有 `.pdf`、`.epub`、`.docx`、`.pptx`、`.xlsx`、`.odt`、`.odp`、`.ods` 进入缩略图链路。文本、网页与未列入白名单的文档不产生 `ThumbnailURL`、不触发原生缩略图、不暴露 pending 原文；文档也不能通过 POST 上传缩略图。文档不写入宽高与时长。

### 7. 远程媒体读取、安全不变量与独立预算

- **入库期元数据探测**：先读有界头部（图片/音频 2 MiB、视频 512 KiB）调用 `formatprobe.Probe`；期望字段缺失且 `Content-Length` 大于头部长度时经 `remoteRangeReader` 按需 Range 读取尾部 `moov` 或音频封面，预算独立且失败不影响元数据。
- **视图按需缩略图独立预算**：`GET /resource-thumbnail/<id>?size=<tier>` 对 `SourceTypeURL` 在缓存未命中时按需构建并持久化：
  - 远程图片：`remoteSem(4)`、单图 ≤20 MiB、全局共享在途缓冲 ≤96 MiB、8s 超时；
  - 远程视频：`remoteVideoSem(2)`、单会话硬预算 **12 MiB / 32 次请求 / 10s**、1280px 主帧落盘；
  - 远程 PDF：`remoteDocSem(2)`、单文件 ≤16 MiB（纳入 96 MiB 共享在途缓冲）、10s 超时、强制 `%PDF-` 魔数与 `{application/pdf, application/octet-stream, ""}` 双条件校验、1280px 主帧落盘。
- **硬性安全不变量**：**任何平台原生媒体/文档框架或外部子进程严禁直接访问外部不可信 HTTP(S) URL**。远程视频一律经由独立监听器 `RemoteRangeProxy`（`127.0.0.1:0` + 32 字节一次性 Token + `RemoteAddr`/`Host` 强校验 + 禁 `Origin` + MIME/偏移 0 容器魔数白名单 + Session `ETag`/`Last-Modified` 锁定 + 禁 `3xx` 透传）转发给 `remote.NewSSRFSafeRangeClient`：直连与代理回退路径在 `DialContext` 强校验全部解析 IP 消除 DNS Rebinding，系统代理路径在初始请求与每跳重定向（≤3 跳）前执行目标 URL 与 DNS 预解析公网 IP 校验（用户显式配置的系统代理侧 DNS Rebinding 记为残余信任边界）。
- **负缓存与取消边界**：单会话确定性失败（不支持格式、平台缺少原生远程抽帧能力 `ErrPlatformUnsupported`、403/404/410、不支持 Range、单会话预算耗尽）受 `urlGen` 门控写入后端 5 分钟 `remoteNegCache`；其中 `ErrPlatformUnsupported` 因平台不发起回环请求、零命中属预期，在回环零命中启发式之前短路写负缓存并快速降级为 `ErrUnsupportedThumbnail`，与「具备原生能力但本机回环零命中（疑似系统 PAC/代理劫持）」明确区分；`context.Canceled`、全局 96 MiB 缓冲满（`errRemoteBufferFull`）及 PAC 劫持零命中绝不写负缓存；前端 `thumbnailState.ts` 仅保留 20s 短 TTL 失败记忆抑制虚拟滚动高频重试。

### 8. 封面写入与通知

URL 封面通过 core 的 `URLArtworkSink` 端口在事务提交后落盘；写入成功时 touch `source.updated_at` 并通过既有 `library:changed` 通知前端，使带版本号的缩略图 URL 刷新。`assets` 的写路径由 `beginWrite` 与关闭检查保护，运行时关闭时不会在 `Close` 之后继续写盘。

## 后果

- 新增格式只需改 `formatprobe` 与少量策略表，不再同步多处解析器；测试可以直接针对两个核心入口覆盖容器、截断与畸形输入。
- 后端成为宽高与时长的唯一权威，前端回写只补缺；不支持格式的重复抓取被进程内负缓存限制。
- 远程探测受预算约束：超出约 2 MiB 的 `moov` 或约 1 MiB 的封面会静默缺失，这是可接受的残余风险，不为此放宽预算或引入流式重试。
- 原生回退仍是平台相关能力：不引入外部 `ffmpeg` 探测或捆绑（零安装包体积增量与 LGPL/GPL 合规负担）；Windows 缺 HEVC/AV1/WebM MFT 或 Linux 缺 GStreamer 插件/`pdftoppm` 时统一优雅降级为 `ErrUnsupportedThumbnail`（退回静态图标并保留 `PreviewDrawer` 单实例机会性回填）。CI 维持不承诺平台原生编解码输出的原则，同时对 `RemoteRangeProxy` 的安全边界、魔数白名单、预算熔断与 `singleflight` 并发语义维持 100% 跨平台确定性 `-race` 单测覆盖。
- 不持久化探测状态意味着「支持但得不出字段」的文件可能在每次启动重探一次；由 `mediaMetaAttempted` 与 `mediaMetaAdds` 限制为不重复写库、不发事件。
