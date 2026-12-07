# ADR-0015: Interweave 媒体元数据、格式探测与封面资产架构

- **Date**: 2026-12-07
- **Status**: 已接受
- **关联**: [ADR-0007](./0007-interweave-backend.md)（后端分层与 Wails allowlist）、[ADR-0014](./0014-interweave-universe-architecture.md)（资源视图消费方）

## 背景

图片、视频、音频的宽高、时长与内嵌封面原先分散在 `library/media`、`library/core` 与 `remote`：EXIF 方向、ISO BMFF box 遍历、音频容器时长和封面解析各有一份实现，能力矩阵随格式增加而漂移；音频时长长期缺失，视频完整性判定又把「有宽高」误当「已完整」，导致 audio-only MP4 反复探测写库。远程 URL 只抓固定头部，非 faststart 的 M4A/视频拿不到 `moov` 元数据，也无法区分「格式不支持」与「本次读取不完整」。

本 ADR 记录把格式知识收口到单一纯 Go 模块、把展示字段与封面资产分层、并明确时长权威来源后的架构取舍。

## 决策

### 1. 格式知识只存在于 internal/formatprobe

`apps/interweave/backend/internal/formatprobe` 是唯一理解媒体容器与编码格式的包，对外只保留两个核心入口与一个辅助导出：

- `Probe(io.ReaderAt, size int64) (Descriptor, bool)`：返回 `Descriptor{Width, Height, DurationMs, VideoTrack}`，`0` 表示未知。
- `ExtractArtwork(io.ReaderAt, size int64) (Artwork, bool)`：返回未验证、未解码的原始内嵌封面字节。
- `JPEGOrientation(io.Reader) uint16`：缩略图转码复用 EXIF 方向，不计入核心入口。

`size` 是调用方当前可读的范围，而不是「文件总长或未知哨兵」：本地文件传实际长度，远程传已抓取头部前缀的长度，因此同一套解析器可以处理真实文件、截断文件与远程前缀，不需要按入口分叉语义。`internal/` 不注册 Wails Service、不被前端直接调用，也不 import `core`、`storage` 或 `remote`，保持依赖无环。

`library/assets`、`library/core` 与 `remote` 只消费 `formatprobe`，不得再实现容器遍历、EXIF 解析或封面定位。`library/assets` 不再保留 `audio_cover`、`ExtractImageDimensions` 或 `findMP4AtomCover` 之类的重复实现。

### 2. 展示字段、封面资产与缩略图策略分层

- **core** 拥有「哪些 Source 允许写入哪些字段」的产品规则：`ExpectedMetaFields(kind)` 面向 URL 与无扩展名入口，`ExpectedFileMetaFields(kind, location)` 再叠加扩展名能力；`filterMediaMeta` 在写库前裁剪容器额外输出。
- **assets** 拥有展示资产策略：缩略图生成、缓存键、原生回退、像素上限、内嵌封面转码与 `art-` 缓存；`ThumbnailAllowed` / `ThumbnailUploadAllowed` / `DocumentThumbnailAllowed` 是 GET、POST、pending 与 DTO 共用的单一门控。
- **remote** 只负责出站抓取与有界读取，把字节交给 `formatprobe`，不解释格式。
- `service` 只做 DTO 映射，`ThumbnailURL` 的签发同样经过 `ThumbnailAllowed`，并附带 `?v=<updatedAt>` 使封面或元数据写入后缓存失效。

依赖方向为 `service → assets / core`、`assets → core / storage / formatprobe`、`core → storage / remote / formatprobe`、`remote → formatprobe`；`formatprobe` 不依赖任何 library 包。

### 3. 时长以后端为权威

- 音频时长按容器解析：M4A 读 `mvhd`，FLAC 读 `STREAMINFO`，WAV 仅在 `fmt` 声明的 byteRate 与 `data` 声明的长度都落在可读范围内时计算；MP3 只认头部 Xing/Info 帧数，没有 Xing 时保持未知，不按文件大小估算。
- 视频时长来自 `moov/mvhd`，与视频轨宽高解耦：audio-only MP4 也能得到时长；宽高只是 best-effort，不参与 `MetaComplete`。
- `MetaComplete(kind, meta)` 按「期望字段是否已存在」判定：图片看宽高，音频与视频看时长，文档恒为完整。`MediaMetaBackfillEligible` 排除没有纯 Go 解析能力、只能依赖原生回退的格式。
- 写入模式按入口区分：ingest 与 backfill 用 merge，手动 Refresh 用 replace 且仅在探测成功并得到至少一个期望字段时执行，打开详情与前端回写用 fill-only。前端 `ReportSourceMediaMeta` 必须携带 location，与库内不一致的迟到回写直接丢弃，后端已有值不会被覆盖。
- 进程内对同一 Source 记录一次探测尝试并带负缓存，避免不支持格式在每次启动或每次打开详情时重复抓取；不新增持久化探测状态列，`source_media_meta` 表结构保持不变。

### 4. VideoTrack 三态只服务探测阶段

`formatprobe.VideoTrack` 取 `Unknown` / `Absent` / `Present`，由 `core.MediaProbe` 承载，仅用于决定是否回退到原生视频抽帧。它不写入 `source_media_meta`，也不参与完整性判定，避免从数据库重建探测上下文时把「未知」误当「无视频轨」，或让轨道状态成为第二套持久化事实。

### 5. 内嵌封面统一进入 assets 降级链

本地缩略图按 kind 选择降级链：

- 图片：Go 解码 → 原生 still。
- 视频：内嵌封面（MP4 `covr`、MKV `AttachedFile`）→ 原生视频帧。
- 音频：内嵌封面（ID3 APIC/PIC、FLAC PICTURE、Ogg/Opus、MP4 `covr`）→ 原生 still。
- 文档：ZIP 容器内嵌封面（EPUB/OOXML/ODF）→ 原生 still（PDF 交给操作系统）。

内嵌封面提取与解码受 `artworkSem` 限制，避免视频并发任务同时解码大图；所有缩略图入口共用 64 MP 像素上限。缓存对非图片 kind 使用 `v2-` 盐触发存量视频/音频重建，图片缓存键保持稳定；远程封面使用独立 `art-` 键，`Prune` 对 URL Source 同时保留 `url-` 与 `art-`。

### 6. 文档封面按扩展名白名单开放

只有 `.pdf`、`.epub`、`.docx`、`.pptx`、`.xlsx`、`.odt`、`.odp`、`.ods` 进入缩略图链路。文本、网页与未列入白名单的文档不产生 `ThumbnailURL`、不触发原生缩略图、不暴露 pending 原文；文档也不能通过 POST 上传缩略图。文档不写入宽高与时长。

### 7. 远程媒体使用共享 Range ReaderAt 与独立预算

远程抓取先读有界头部（图片/音频/视频 2 MiB），用 `bytes.NewReader` 调用 `formatprobe.Probe`；期望字段仍缺失且 `Content-Length` 大于头部长度时，构造实现 `io.ReaderAt` 的 `remoteRangeReader`，按需 Range 读取尾部 `moov` 或封面，并校验 `Content-Range` 的起点与总长。探测与封面使用独立请求/字节预算，封面失败不影响元数据；没有 Range、没有 `Content-Length` 或预算耗尽时返回部分结果，不写入猜测值。远程视频不提取封面，远程文档不做封面。

### 8. 封面写入与通知

URL 封面通过 core 的 `URLArtworkSink` 端口在事务提交后落盘；写入成功时 touch `source.updated_at` 并通过既有 `library:changed` 通知前端，使带版本号的缩略图 URL 刷新。`assets` 的写路径由 `beginWrite` 与关闭检查保护，运行时关闭时不会在 `Close` 之后继续写盘。

## 后果

- 新增格式只需改 `formatprobe` 与少量策略表，不再同步多处解析器；测试可以直接针对两个核心入口覆盖容器、截断与畸形输入。
- 后端成为宽高与时长的唯一权威，前端回写只补缺；不支持格式的重复抓取被进程内负缓存限制。
- 远程探测受预算约束：超出约 2 MiB 的 `moov` 或约 1 MiB 的封面会静默缺失，这是可接受的残余风险，不为此放宽预算或引入流式重试。
- 原生回退仍是平台相关能力：PDF/Office 封面与视频抽帧在 CI 只断言路由与降级，不承诺平台输出；原生回退给出的宽高仍可能是缩略图尺寸，属于已知限制。
- 不持久化探测状态意味着「支持但得不出字段」的文件可能在每次启动重探一次；由 `mediaMetaAttempted` 与 `mediaMetaAdds` 限制为不重复写库、不发事件。
